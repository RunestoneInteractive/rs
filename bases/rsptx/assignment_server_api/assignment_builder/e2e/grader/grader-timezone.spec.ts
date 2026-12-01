import { APIRequestContext, expect, test } from "@playwright/test";

import { gotoApp } from "../fixtures/appNav";
import { createCycleAssignment, createCycleMchoice } from "../fixtures/authorAssignment";
import { deleteAssignmentViaApi, setAssignmentVisible } from "../fixtures/scratch";
import { answerMchoiceInBook, openStudentBook } from "../fixtures/students";

const COURSE_TIMEZONE = "America/New_York";
const BROWSER_TIMEZONE = "Asia/Tokyo";
const UPDATE_COURSE_SETTING = "/admin/instructor/update_course_setting";
const STUDENT = "testuser2";
const RUN_ID = Date.now().toString(36);

interface HistoryItem {
  id: number;
  timestamp?: string;
}

interface LateStudentsDetail {
  due_date: string;
  course_timezone: string;
}

const responseDetail = async <T>(response: Awaited<ReturnType<APIRequestContext["get"]>>) => {
  expect(response.ok(), `HTTP ${response.status()} for ${response.url()}`).toBe(true);
  return ((await response.json()) as { detail: T }).detail;
};

const setCourseTimezone = async (request: APIRequestContext, timezone: string): Promise<void> => {
  const response = await request.post(UPDATE_COURSE_SETTING, {
    data: { setting: "timezone", value: timezone }
  });

  expect(response.ok(), `Could not set course timezone to ${timezone}`).toBe(true);
};

const parseUtc = (value: string): Date =>
  new Date(value.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`);

const formatInTimezone = (value: string, timeZone: string): string =>
  parseUtc(value).toLocaleString("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short"
  });

test.use({ timezoneId: BROWSER_TIMEZONE });

test(
  "attempt history uses the course timezone instead of the browser timezone",
  { tag: ["@p1", "@grader", "@timezone"] },
  async ({ page, browser }, testInfo) => {
    test.slow();

    const assignmentName = `e2e-${testInfo.workerIndex}-${RUN_ID}-timezone`;
    const divId = `e2e_timezone_q_${testInfo.workerIndex}_${RUN_ID}`;
    let assignmentId: number | undefined;
    let book: Awaited<ReturnType<typeof openStudentBook>> | undefined;
    let originalTimezone = "UTC";
    let timezoneChanged = false;

    try {
      try {
        book = await openStudentBook(browser, STUDENT);
      } catch (error) {
        test.skip(true, String(error));
        return;
      }

      assignmentId = await createCycleAssignment(page, assignmentName);
      const question = await createCycleMchoice(
        page,
        { id: assignmentId, name: assignmentName },
        { name: divId }
      );

      await setAssignmentVisible(page, assignmentName);
      await answerMchoiceInBook(book.page, { assignmentId, divId, correct: false });
      await answerMchoiceInBook(book.page, { assignmentId, divId, correct: true });

      const historyDetail = await responseDetail<{ history: HistoryItem[] }>(
        await page.request.get(
          `/assignment/instructor/grader/questions/history?assignment_id=${assignmentId}` +
            `&question_id=${question.id}&sid=${STUDENT}`
        )
      );
      const history = historyDetail.history.filter(({ timestamp }) => timestamp);

      expect(history).toHaveLength(2);

      const lateUrl = `/assignment/instructor/assignments/${assignmentId}/late_students`;
      const original = await responseDetail<LateStudentsDetail>(await page.request.get(lateUrl));

      originalTimezone = original.course_timezone || "UTC";
      await setCourseTimezone(page.request, COURSE_TIMEZONE);
      timezoneChanged = true;

      const late = await responseDetail<LateStudentsDetail>(await page.request.get(lateUrl));

      expect(late.course_timezone).toBe(COURSE_TIMEZONE);

      await gotoApp(page, `/grader/${assignmentId}/questions/${question.id}/students/${STUDENT}`);

      const timestamps = history.map(({ timestamp }) =>
        formatInTimezone(timestamp!, COURSE_TIMEZONE)
      );
      const latest = timestamps.at(-1)!;
      const browserLatest = formatInTimezone(history.at(-1)!.timestamp!, BROWSER_TIMEZONE);
      const attemptBar = page.locator('[data-tour="grader-history"]');

      await expect(page.getByTitle("Assignment deadline in the course timezone")).toContainText(
        formatInTimezone(late.due_date, COURSE_TIMEZONE)
      );
      await expect(attemptBar).toContainText("Attempt 2 of 2");
      await expect(attemptBar).toContainText(latest);
      await expect(page.getByRole("button", { name: /^#\d/ })).toHaveCount(2);
      expect(latest).not.toBe(browserLatest);
      await expect(attemptBar).not.toContainText(browserLatest);
      await expect(attemptBar).toContainText("correct");

      await page.getByRole("button", { name: "Previous attempt" }).click();

      await expect(attemptBar).toContainText("Attempt 1 of 2");
      await expect(attemptBar).toContainText("wrong");
    } finally {
      if (timezoneChanged) {
        await setCourseTimezone(page.request, originalTimezone);
      }
      await book?.context.close();
      if (assignmentId !== undefined) {
        await deleteAssignmentViaApi(page.request, assignmentId);
      }
    }
  }
);

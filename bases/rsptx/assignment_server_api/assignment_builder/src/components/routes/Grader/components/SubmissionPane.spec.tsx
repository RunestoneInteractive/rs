import type { GraderAnswerHistoryItem, GraderStudentAnswer } from "@store/grader/grader.logic.api";
import userEvent from "@testing-library/user-event";
import { beforeEach, vi } from "vitest";

import { renderWithMantine, screen } from "@/test/renderWithMantine";

import { SubmissionPane } from "./SubmissionPane";

const mocks = vi.hoisted(() => ({
  useGetAnonymousGraderHistoryQuery: vi.fn(),
  useGetGraderHistoryQuery: vi.fn(),
  history: [
    { id: 1, answer: "first", timestamp: "2026-01-15T00:00:00" },
    { id: 2, answer: "second", timestamp: "2026-07-15T00:00:00" }
  ] as GraderAnswerHistoryItem[]
}));

vi.mock("@store/grader/grader.logic.api", () => ({
  useGetAnonymousGraderHistoryQuery: mocks.useGetAnonymousGraderHistoryQuery,
  useGetGraderHistoryQuery: mocks.useGetGraderHistoryQuery
}));

vi.mock("./questionTypes", () => ({
  AnswerRenderer: () => <div>Answer preview</div>,
  formatCompactAnswer: () => "Answer"
}));

const student: GraderStudentAnswer = {
  sid: "student-1",
  answer: "second",
  attempts: 2,
  max_points: 2
};

const renderPane = () =>
  renderWithMantine(
    <SubmissionPane
      assignmentId={1}
      questionId={2}
      questionName="Question"
      questionType="mchoice"
      courseTimezone="America/New_York"
      student={student}
    />
  );

describe("SubmissionPane", () => {
  beforeEach(() => {
    mocks.useGetAnonymousGraderHistoryQuery.mockReset();
    mocks.useGetGraderHistoryQuery.mockReset();
    mocks.useGetAnonymousGraderHistoryQuery.mockReturnValue({ data: undefined });
    mocks.useGetGraderHistoryQuery.mockReturnValue({ data: { history: mocks.history } });
  });

  it("names the slider thumb and gives the attempt number as its value", async () => {
    renderPane();

    const slider = await screen.findByRole("slider", { name: "Attempt" });

    expect(slider).toHaveAttribute("aria-valuenow", "2");
    expect(slider).toHaveAttribute("aria-valuemin", "1");
    expect(slider).toHaveAttribute("aria-valuemax", "2");
  });

  it("marks the attempt on screen as current in the attempt list", async () => {
    renderPane();

    const first = await screen.findByRole("button", { name: /#1/ });
    const second = screen.getByRole("button", { name: /#2/ });

    expect(second).toHaveAttribute("aria-current", "true");
    expect(first).not.toHaveAttribute("aria-current");

    await userEvent.click(first);

    expect(first).toHaveAttribute("aria-current", "true");
    expect(second).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("slider", { name: "Attempt" })).toHaveAttribute("aria-valuenow", "1");
  });

  it("renders attempt timestamps in the course timezone", async () => {
    renderWithMantine(
      <SubmissionPane
        assignmentId={1}
        questionId={2}
        questionName="Question"
        questionType="mchoice"
        courseTimezone="America/New_York"
        student={student}
      />
    );

    const latestTimestamp = "Jul 14, 2026, 08:00 PM EDT";

    expect(await screen.findAllByText(latestTimestamp)).toHaveLength(2);
    expect(screen.getByTitle(latestTimestamp)).toBeInTheDocument();
    expect(screen.queryByText("Jul 15, 2026, 12:00 AM UTC")).not.toBeInTheDocument();
  });

  it("updates the active timestamp across DST when navigating attempts", async () => {
    const user = userEvent.setup();

    renderWithMantine(
      <SubmissionPane
        assignmentId={1}
        questionId={2}
        questionName="Question"
        questionType="mchoice"
        courseTimezone="America/New_York"
        student={student}
      />
    );

    expect(await screen.findAllByText("Jul 14, 2026, 08:00 PM EDT")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Previous attempt" }));

    expect(screen.getByRole("status")).toHaveTextContent("Attempt 1 of 2");
    expect(screen.getAllByText("Jan 14, 2026, 07:00 PM EST")).toHaveLength(2);
    expect(screen.getAllByText("Jul 14, 2026, 08:00 PM EDT")).toHaveLength(1);
  });

  it("loads anonymous history with the opaque token and skips the identity endpoint", async () => {
    mocks.useGetAnonymousGraderHistoryQuery.mockReturnValue({
      data: { student_token: "opaque-token", history: mocks.history, useinfo: [] }
    });

    renderWithMantine(
      <SubmissionPane
        assignmentId={1}
        questionId={2}
        questionName="Question"
        questionType="mchoice"
        courseTimezone="America/New_York"
        student={{ ...student, sid: "opaque-token", anonymous: true }}
        anonymous
      />
    );

    expect(await screen.findByRole("slider", { name: "Attempt" })).toHaveAttribute(
      "aria-valuenow",
      "2"
    );
    expect(mocks.useGetAnonymousGraderHistoryQuery).toHaveBeenCalledWith(
      { assignmentId: 1, questionId: 2, studentToken: "opaque-token" },
      { skip: false }
    );
    expect(mocks.useGetGraderHistoryQuery).toHaveBeenCalledWith(
      { assignmentId: 1, questionId: 2, sid: "opaque-token" },
      { skip: true }
    );
    expect(screen.queryByText("opaque-token")).not.toBeInTheDocument();
  });
});

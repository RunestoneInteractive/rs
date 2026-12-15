import { Slider } from "@mantine/core";
import {
  GraderAnswerHistoryItem,
  GraderStudentAnswer,
  useGetAnonymousGraderHistoryQuery,
  useGetGraderHistoryQuery
} from "@store/grader/grader.logic.api";
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { formatInTimezone } from "@/utils/courseTimezone";
import { parseUTCDate } from "@/utils/date";

import styles from "../Grader.module.css";
import { useGraderTourContext } from "../tour/GraderTourContext";
import { getDemoHistoryFor } from "../tour/graderDemoData";

import { AnswerRenderer, formatCompactAnswer } from "./questionTypes";
import { CorrectChipKind, correctChipKind, formatAnswer } from "./submissionPaneHelpers";

interface Props {
  assignmentId: number;
  questionId: number;
  questionName: string;
  questionType: string;
  courseTimezone: string;
  htmlsrc?: string;
  student: GraderStudentAnswer;
  anonymous?: boolean;
}

export interface SubmissionPaneHandle {
  prevAttempt: () => void;

  nextAttempt: () => void;
}

const CHIP_CLASS: Record<CorrectChipKind, string> = {
  correct: styles.chipCorrect,
  partial: styles.chipPartial,
  wrong: styles.chipWrong
};

const correctChip = (
  h: Pick<GraderAnswerHistoryItem, "correct" | "percent">
): { label: string; cls: string } | null => {
  const kind = correctChipKind(h);

  return kind ? { label: kind, cls: CHIP_CLASS[kind] } : null;
};

export const SubmissionPane = forwardRef<SubmissionPaneHandle, Props>(function SubmissionPane(
  {
    assignmentId,
    questionId,
    questionName,
    questionType,
    courseTimezone,
    htmlsrc,
    student,
    anonymous = false
  },
  ref
) {
  const { isDemo } = useGraderTourContext();
  const { data: historyData } = useGetGraderHistoryQuery(
    { assignmentId, questionId, sid: student.sid },
    { skip: isDemo || anonymous }
  );
  const { data: anonymousHistoryData } = useGetAnonymousGraderHistoryQuery(
    { assignmentId, questionId, studentToken: student.sid },
    { skip: isDemo || !anonymous }
  );

  // TODO(eslint): Stabilize history without changing demo or query update behavior.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const history: GraderAnswerHistoryItem[] = isDemo
    ? getDemoHistoryFor(student.sid).history
    : ((anonymous ? anonymousHistoryData : historyData)?.history ?? []);

  const [activeAttempt, setActiveAttempt] = useState<number>(-1);

  useEffect(() => {
    setActiveAttempt(history.length ? history.length - 1 : -1);
  }, [student.sid, history.length]);

  const currentAnswer = useMemo(
    () => (activeAttempt >= 0 && history[activeAttempt]) || null,
    [activeAttempt, history]
  );

  const displayedAnswer = formatAnswer(currentAnswer?.answer ?? student.answer ?? "");
  const chip = correctChip(currentAnswer ?? student);
  const totalAttempts = history.length;
  const isLatest = activeAttempt === totalAttempts - 1;
  const currentTimestamp = currentAnswer?.timestamp
    ? formatAttemptTimestamp(currentAnswer.timestamp, courseTimezone)
    : null;

  const goPrevAttempt = () => setActiveAttempt((i) => Math.max(0, i - 1));
  const goNextAttempt = () => setActiveAttempt((i) => Math.min(totalAttempts - 1, i + 1));

  useImperativeHandle(
    ref,
    () => ({
      prevAttempt: goPrevAttempt,
      nextAttempt: goNextAttempt
    }),

    // TODO(eslint): Audit the imperative handle dependencies without changing navigation behavior.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [totalAttempts]
  );

  return (
    <div className={styles.submissionPane} data-tour="grader-preview-pane">
      <div className={styles.attemptBar} data-tour="grader-history">
        <div className={styles.attemptBarRow}>
          <span className={styles.attemptLabel} role="status" aria-live="polite" aria-atomic="true">
            <Icon name="history" size={14} />
            <strong>
              {totalAttempts > 0
                ? `Attempt ${activeAttempt + 1} of ${totalAttempts}`
                : "No attempts"}
            </strong>
            {isLatest && totalAttempts > 1 && <span className={styles.latestBadge}>latest</span>}
          </span>
          {chip && <span className={`${styles.chip} ${chip.cls}`}>{chip.label}</span>}
          {currentTimestamp && <span className={styles.attemptTimestamp}>{currentTimestamp}</span>}
          <span className={styles.spacer} />
          <button
            type="button"
            className={styles.attemptStepBtn}
            onClick={goPrevAttempt}
            disabled={activeAttempt <= 0}
            aria-label="Previous attempt"
            title="Previous attempt"
          >
            <Icon name="chevron-left" size={14} />
          </button>
          <button
            type="button"
            className={styles.attemptStepBtn}
            onClick={goNextAttempt}
            disabled={activeAttempt >= totalAttempts - 1}
            aria-label="Next attempt"
            title="Next attempt"
          >
            <Icon name="chevron-right" size={14} />
          </button>
        </div>
        {totalAttempts > 1 && (
          <Slider
            // The value is the attempt number, so the slider reads and shows
            // the same number as the label above it.
            value={activeAttempt + 1}
            onChange={(attempt) => setActiveAttempt(attempt - 1)}
            min={1}
            max={totalAttempts}
            step={1}
            className={styles.attemptSlider}
            thumbLabel="Attempt"
          />
        )}
      </div>

      <div className={styles.submissionRenderer}>
        <AnswerRenderer
          questionType={questionType}
          htmlsrc={htmlsrc}
          answer={displayedAnswer}
          correct={currentAnswer?.correct ?? student.correct}
          percent={currentAnswer?.percent ?? student.percent}
          history={history}
          questionName={questionName}
          questionId={questionId}
          sid={student.sid}
          activeAttemptIndex={activeAttempt}
        />
      </div>

      {totalAttempts > 0 && (
        <details className={styles.attemptDetails} open={totalAttempts <= 3}>
          <summary className={styles.attemptSummary}>
            <Icon name="list" size={14} /> All attempts ({totalAttempts})
          </summary>
          <div className={styles.attemptList}>
            {history.map((h, idx) => {
              const c = correctChip(h);
              const active = idx === activeAttempt;
              const raw = formatAnswer(h.answer);
              const summary = formatCompactAnswer(questionType, raw, htmlsrc);
              const timestamp = h.timestamp
                ? formatAttemptTimestamp(h.timestamp, courseTimezone)
                : null;

              return (
                <button
                  type="button"
                  key={h.id}
                  className={`${styles.historyItem} ${active ? styles.active : ""}`}
                  aria-current={active ? "true" : undefined}
                  onClick={() => setActiveAttempt(idx)}
                  title={timestamp || ""}
                >
                  <div className={styles.historyMeta}>
                    <strong>#{idx + 1}</strong>
                    {timestamp && <span>{timestamp}</span>}
                    {c && <span className={`${styles.chip} ${c.cls}`}>{c.label}</span>}
                    {idx === totalAttempts - 1 && totalAttempts > 1 && (
                      <span className={styles.latestBadge}>latest</span>
                    )}
                  </div>
                  <div className={styles.historyAnswer}>
                    {summary.slice(0, 200) || "(empty)"}
                    {summary.length > 200 ? "…" : ""}
                  </div>
                </button>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
});

const formatAttemptTimestamp = (timestamp: string, courseTimezone: string): string =>
  formatInTimezone(parseUTCDate(timestamp), courseTimezone);

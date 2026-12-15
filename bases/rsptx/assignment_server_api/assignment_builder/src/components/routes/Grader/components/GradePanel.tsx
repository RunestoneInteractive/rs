import { Button, NumberInput, Switch, Textarea, Tooltip } from "@mantine/core";
import { GraderStudentAnswer } from "@store/grader/grader.logic.api";
import React, { forwardRef, useImperativeHandle, useRef } from "react";

import { Icon } from "@/components/ui/Icon";

import styles from "../Grader.module.css";
import { AutoSaveStatus } from "../hooks/useAutoSaveGrade";
import { studentDisplayName } from "../state/graderSelectors";

import { SaveStatusPill } from "./SaveStatusPill";

interface Props {
  student?: GraderStudentAnswer | null;
  maxPoints: number;
  score: number;
  comment: string;
  status: AutoSaveStatus;
  errorMessage?: string;
  hasPrev: boolean;
  hasNext: boolean;
  positionLabel?: string;

  disabled?: boolean;
  onScoreChange: (n: number) => void;
  onCommentChange: (s: string) => void;
  onCommentBlur: () => void;
  onScoreBlur: () => void;
  onPrev: () => void;
  onNext: () => void;
  onRetry: () => void;

  autoAdvance?: boolean;
  onAutoAdvanceChange?: (value: boolean) => void;

  /** Offered beside the save status when the student's last save can be undone. */
  onUndo?: () => void;
  /** Whether J and K move between students; the buttons name them only then. */
  singleKeyShortcuts?: boolean;
}

export interface GradePanelHandle {
  focusGrade: () => void;
  focusComment: () => void;
}

export const GradePanel = forwardRef<GradePanelHandle, Props>(function GradePanel(props, ref) {
  const {
    student,
    maxPoints,
    score,
    comment,
    status,
    errorMessage,
    hasPrev,
    hasNext,
    positionLabel,
    disabled,
    onScoreChange,
    onCommentChange,
    onCommentBlur,
    onScoreBlur,
    onPrev,
    onNext,
    onRetry,
    autoAdvance,
    onAutoAdvanceChange,
    onUndo,
    singleKeyShortcuts = true
  } = props;

  const scoreInputRef = useRef<HTMLInputElement | null>(null);
  const commentRef = useRef<HTMLTextAreaElement | null>(null);

  useImperativeHandle(ref, () => ({
    focusGrade: () => scoreInputRef.current?.focus(),
    focusComment: () => commentRef.current?.focus()
  }));

  const isDisabled = disabled || !student;
  const studentName = student ? studentDisplayName(student) : "No student selected";
  const prevLabel = singleKeyShortcuts ? "Previous student (K)" : "Previous student";
  const nextLabel = singleKeyShortcuts ? "Next student (J)" : "Next student";

  return (
    <div className={styles.gradePane} data-tour="grader-grade-panel">
      <div className={styles.gradePaneHeader}>
        <Icon name="user" size={18} className={styles.gradePaneAvatar} />
        <div
          className={styles.gradePaneIdentity}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {/* A heading, so heading navigation lands just before the fields. */}
          <h3 className={styles.gradePaneName}>{studentName}</h3>
          <div className={styles.gradePaneMeta}>
            {student ? (
              <>
                {!student.anonymous && <span className="mono">{student.sid}</span>}
                <span>
                  {!student.anonymous && " · "}
                  {student.attempts} attempt{student.attempts === 1 ? "" : "s"}
                </span>
                {positionLabel && <span> · {positionLabel}</span>}
              </>
            ) : (
              <span>No submissions for this question</span>
            )}
          </div>
        </div>
        <SaveStatusPill status={status} onRetry={onRetry} errorMessage={errorMessage} />
        {onUndo && (
          <Button
            leftSection={<Icon name="undo" size={14} />}
            variant="subtle"
            size="xs"
            onClick={onUndo}
          >
            Undo save
          </Button>
        )}
      </div>

      {onAutoAdvanceChange && (
        <Switch
          data-tour="grader-auto-advance"
          className={styles.autoAdvanceToggle}
          title="When on, jumps to the next ungraded student a moment after saving. You can always undo from the toast."
          checked={!!autoAdvance}
          onChange={(e) => onAutoAdvanceChange(e.currentTarget.checked)}
          size="xs"
          label={
            <span className={styles.autoAdvanceLabel}>
              <Icon name="forward" />
              <span>Auto-advance after save</span>
            </span>
          }
        />
      )}

      <div className={styles.gradePaneNav}>
        <Tooltip label={prevLabel} position="bottom">
          <Button
            leftSection={<Icon name="chevron-left" size={14} />}
            variant="default"
            onClick={onPrev}
            disabled={!hasPrev}
            size="xs"
            aria-label={prevLabel}
          >
            Prev
          </Button>
        </Tooltip>
        <Tooltip label={nextLabel} position="bottom">
          <Button
            rightSection={<Icon name="chevron-right" size={14} />}
            variant="default"
            onClick={onNext}
            disabled={!hasNext}
            size="xs"
            aria-label={nextLabel}
            data-tour="grader-next"
          >
            Next
          </Button>
        </Tooltip>
      </div>

      <div>
        <label className={styles.fieldLabel} htmlFor="grader-points-input">
          Points (max {maxPoints})
        </label>
        <div data-tour="grader-points-input" className={styles.scoreRow}>
          <NumberInput
            id="grader-points-input"
            ref={scoreInputRef}
            value={score}
            onChange={(v) => onScoreChange(typeof v === "number" ? v : 0)}
            onBlur={onScoreBlur}
            min={0}
            max={maxPoints}
            clampBehavior="strict"
            disabled={isDisabled}
            classNames={{ input: styles.scoreInput }}
          />
        </div>
      </div>

      <div>
        <label className={styles.fieldLabel} htmlFor="grader-comment-input">
          Comment
        </label>
        <Textarea
          id="grader-comment-input"
          ref={commentRef}
          data-tour="grader-comment-input"
          value={comment}
          onChange={(e) => onCommentChange(e.currentTarget.value)}
          onBlur={onCommentBlur}
          rows={4}
          disabled={isDisabled}
          placeholder={
            isDisabled
              ? "No submissions to comment on yet"
              : "Leave feedback the student will see on their results page"
          }
        />
      </div>
    </div>
  );
});

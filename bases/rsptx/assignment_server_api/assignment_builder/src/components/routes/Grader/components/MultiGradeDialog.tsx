import {
  Button,
  Center,
  Loader,
  Modal,
  NumberInput,
  Progress,
  Radio,
  Table,
  Textarea,
  TextInput,
  VisuallyHidden
} from "@mantine/core";
import {
  GraderQuestionStats,
  GraderStudentAnswer,
  useGetCourseRosterQuery,
  useGetGraderAnswersQuery,
  useRecomputeTotalsMutation,
  useSaveGradeMutation
} from "@store/grader/grader.logic.api";
import React, { useId, useMemo, useState } from "react";

import { Icon } from "@/components/ui/Icon";

import styles from "../Grader.module.css";

import { StudentMultiSelect } from "./StudentMultiSelect";
import { CompactAnswerView } from "./questionTypes";

interface MultiGradeDialogProps {
  visible: boolean;
  onHide: () => void;
  assignmentId: number;
  questions: GraderQuestionStats[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

interface DialogStatus {
  text: string;
  error: boolean;
}

const saveReport = (saved: number, total: number, suffix = ""): DialogStatus =>
  saved === total
    ? { text: `Saved ${plural(saved, "grade")}${suffix}.`, error: false }
    : {
        text: `Saved ${saved} of ${plural(total, "grade")}${suffix}. ${total - saved} couldn't be saved. Try again.`,
        error: true
      };

// A button that is busy, or has nothing to do, looks disabled but keeps
// focus: a disabled button would drop keyboard focus out of the dialog the
// moment it was pressed. Its click handler ignores presses meanwhile.
const inactiveProps = (inactive: boolean) => ({
  "data-disabled": inactive || undefined,
  "aria-disabled": inactive || undefined
});

const studentLabel = (a: GraderStudentAnswer) => {
  const name = `${a.first_name ?? ""} ${a.last_name ?? ""}`.trim();

  return name ? `${name} (${a.sid})` : a.sid;
};

interface SectionProps {
  assignmentId: number;
  question: GraderQuestionStats;
  allowedSids: Set<string> | null;
  onSaved: (sids: string[]) => void;
  onReport: (status: DialogStatus | null) => void;
}

const QuestionGradeSection: React.FC<SectionProps> = ({
  assignmentId,
  question,
  allowedSids,
  onSaved,
  onReport
}) => {
  const headingId = useId();
  const { data, isLoading } = useGetGraderAnswersQuery({
    assignmentId,
    questionId: question.id
  });
  const [save] = useSaveGradeMutation();
  const [edits, setEdits] = useState<Record<string, { score?: number | null; comment?: string }>>(
    {}
  );
  const [saving, setSaving] = useState(false);

  const rows = useMemo(() => {
    const answers = data?.answers ?? [];

    return allowedSids ? answers.filter((a) => allowedSids.has(a.sid)) : answers;
  }, [data, allowedSids]);

  const maxPoints = data?.question.max_points ?? question.points;

  const editedSids = Object.keys(edits).filter((sid) => {
    const e = edits[sid];

    return e && (e.score !== undefined || (e.comment ?? "") !== "");
  });

  const setScore = (sid: string, score: number | null) =>
    setEdits((p) => ({ ...p, [sid]: { ...p[sid], score } }));
  const setComment = (sid: string, comment: string) =>
    setEdits((p) => ({ ...p, [sid]: { ...p[sid], comment } }));

  const saveSection = async () => {
    if (editedSids.length === 0 || saving) return;
    setSaving(true);
    onReport(null);
    const saved: string[] = [];

    for (const sid of editedSids) {
      const e = edits[sid];
      const row = rows.find((r) => r.sid === sid);
      const score = e.score ?? row?.score ?? 0;
      const comment = (e.comment ?? "").trim();

      try {
        await save({
          sid,
          div_id: question.name,
          score: Number(score),
          comment,
          questionId: question.id,
          assignmentId
        }).unwrap();
        saved.push(sid);
      } catch {
        // Counted below and reported with the result.
      }
    }
    setEdits({});
    setSaving(false);
    onReport(saveReport(saved.length, editedSids.length, ` for ${question.name}`));
    if (saved.length) onSaved(saved);
  };

  const saveLabel = editedSids.length
    ? `Save ${plural(editedSids.length, "change")}`
    : "Save changes";

  return (
    <div className={styles.sectionCard}>
      <div className={styles.sectionCardHead}>
        {/* A heading, which also names this question's table and Save button. */}
        <h3 id={headingId} className={styles.sectionCardTitle}>
          {question.name} <span className={styles.cellSubtle}>/ {maxPoints} pts</span>
        </h3>
        <Button
          leftSection={saving ? <Loader size={14} /> : <Icon name="save" size={14} />}
          size="xs"
          {...inactiveProps(editedSids.length === 0 || saving)}
          onClick={saveSection}
        >
          {saveLabel}
          <VisuallyHidden> for {question.name}</VisuallyHidden>
        </Button>
      </div>

      {isLoading ? (
        <Center p="md">
          <Loader size="sm" />
        </Center>
      ) : rows.length === 0 ? (
        <p className={`${styles.textSubtle} ${styles.sectionEmpty}`}>No matching submissions.</p>
      ) : (
        <div className={styles.sectionTableScroll}>
          <Table
            className={styles.multiGradeGrid}
            verticalSpacing="xs"
            stickyHeader
            aria-labelledby={headingId}
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th style={{ minWidth: 160 }}>Student</Table.Th>
                <Table.Th style={{ minWidth: 220 }}>Answer</Table.Th>
                <Table.Th style={{ width: 120 }}>Score</Table.Th>
                <Table.Th style={{ minWidth: 180 }}>Comment</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((r) => (
                <Table.Tr key={r.sid}>
                  <Table.Td>{studentLabel(r)}</Table.Td>
                  <Table.Td>
                    <div className={styles.multiGradeAnswer}>
                      <CompactAnswerView
                        questionType={
                          r.selected_question_type ||
                          data?.question.question_type ||
                          question.question_type
                        }
                        answer={r.answer}
                        htmlsrc={r.selected_htmlsrc || data?.question.htmlsrc || question.htmlsrc}
                      />
                    </div>
                  </Table.Td>
                  <Table.Td>
                    <NumberInput
                      aria-label={`Score for ${studentLabel(r)}`}
                      value={edits[r.sid]?.score ?? r.score ?? ""}
                      onChange={(v) => setScore(r.sid, typeof v === "number" ? v : null)}
                      min={0}
                      max={maxPoints}
                      w={90}
                      size="xs"
                    />
                  </Table.Td>
                  <Table.Td>
                    <TextInput
                      aria-label={`Comment for ${studentLabel(r)}`}
                      value={edits[r.sid]?.comment ?? r.comment ?? ""}
                      onChange={(e) => setComment(r.sid, e.currentTarget.value)}
                      placeholder="optional"
                      size="xs"
                    />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </div>
      )}
    </div>
  );
};

export const MultiGradeDialog: React.FC<MultiGradeDialogProps> = ({
  visible,
  onHide,
  assignmentId,
  questions
}) => {
  const [mode, setMode] = useState<"same" | "grid">("same");
  const [selectedSids, setSelectedSids] = useState<string[]>([]);
  const [sameScore, setSameScore] = useState<number | null>(null);
  const [sameComment, setSameComment] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [affected, setAffected] = useState<Set<string>>(new Set());
  // The outcome of the last save or recompute, shown and announced inside the
  // dialog: a toast would sit outside it, where some screen readers do not
  // announce while the dialog is open.
  const [status, setStatus] = useState<DialogStatus | null>(null);

  const { data: roster } = useGetCourseRosterQuery();
  const [save] = useSaveGradeMutation();
  const [recompute, { isLoading: recomputing }] = useRecomputeTotalsMutation();

  const allowedSids = selectedSids.length ? new Set(selectedSids) : null;

  const maxOfSelection = useMemo(() => Math.max(0, ...questions.map((q) => q.points)), [questions]);

  const close = () => {
    setProgress(null);
    setAffected(new Set());
    setSameScore(null);
    setSameComment("");
    setSelectedSids([]);
    setStatus(null);
    onHide();
  };

  const addAffected = (sids: string[]) =>
    setAffected((prev) => {
      const next = new Set(prev);

      sids.forEach((s) => next.add(s));
      return next;
    });

  const applySame = async () => {
    if (sameScore == null || progress) return;
    const targetSids =
      selectedSids.length > 0 ? selectedSids : (roster ?? []).map((s) => s.username);

    if (targetSids.length === 0) return;

    const comment = sameComment.trim();
    const total = targetSids.length * questions.length;
    let done = 0;
    let saved = 0;

    // Cleared first, so the same message twice in a row is still announced.
    setStatus(null);
    setProgress({ done, total });
    const savedSids: string[] = [];

    for (const sid of targetSids) {
      for (const q of questions) {
        try {
          await save({
            sid,
            div_id: q.name,
            score: Number(sameScore),
            comment,
            questionId: q.id,
            assignmentId
          }).unwrap();
          savedSids.push(sid);
          saved += 1;
        } catch {
          // Counted below and reported with the result.
        }
        done += 1;
        setProgress({ done, total });
      }
    }
    addAffected(savedSids);
    setProgress(null);
    setStatus(saveReport(saved, total));
  };

  const recomputeNow = async () => {
    if (affected.size === 0 || recomputing) return;
    setStatus(null);
    try {
      await recompute({
        assignment_id: assignmentId,
        sids: Array.from(affected)
      }).unwrap();
      setStatus({
        text: `Recomputed totals for ${plural(affected.size, "student")}.`,
        error: false
      });
      setAffected(new Set());
    } catch {
      setStatus({ text: "Couldn't recompute totals. Try again.", error: true });
    }
  };

  return (
    <Modal
      title="Manually grade selected questions"
      opened={visible}
      onClose={close}
      size="860px"
      centered
      closeButtonProps={{ "aria-label": "Close manual grading dialog" }}
    >
      <div className={styles.dialogStack}>
        <p className={styles.dialogIntro}>
          Manually grade {questions.length} selected question
          {questions.length === 1 ? "" : "s"}. Grades are saved per student and protected from later
          auto-grading.
        </p>

        <Radio.Group
          label="Grading mode"
          value={mode}
          onChange={(v) => setMode(v as "same" | "grid")}
        >
          <div className={styles.radioRow}>
            <Radio value="same" label="Same grade for all" />
            <Radio value="grid" label="Grade individually (grid)" />
          </div>
        </Radio.Group>

        <StudentMultiSelect
          selected={selectedSids}
          onChange={setSelectedSids}
          label="Students (leave empty to apply to the whole class)"
          height={170}
        />

        {mode === "same" && (
          <div className={styles.fieldStack}>
            <div className={styles.applyRow}>
              <div>
                <NumberInput
                  label="Score (applied to every student × question)"
                  classNames={{ label: styles.fieldHint }}
                  value={sameScore ?? ""}
                  onChange={(v) => setSameScore(typeof v === "number" ? v : null)}
                  min={0}
                  max={maxOfSelection || undefined}
                />
              </div>
              <div className={styles.grow}>
                <Textarea
                  label="Comment (optional)"
                  classNames={{ label: styles.fieldHint }}
                  value={sameComment}
                  onChange={(e) => setSameComment(e.currentTarget.value)}
                  rows={1}
                />
              </div>
              <Button
                leftSection={progress ? <Loader size={14} /> : <Icon name="check" size={14} />}
                {...inactiveProps(sameScore == null || !!progress)}
                onClick={applySame}
              >
                Apply
              </Button>
            </div>
            {progress && (
              <div>
                <Progress
                  aria-label="Saving grades"
                  value={progress.total ? Math.round((progress.done / progress.total) * 100) : 0}
                />
                <small className={styles.textMuted}>
                  Saving {progress.done} / {progress.total}…
                </small>
              </div>
            )}
          </div>
        )}

        {mode === "grid" && (
          <div className={styles.gridScroll}>
            {questions.map((q) => (
              <QuestionGradeSection
                key={q.id}
                assignmentId={assignmentId}
                question={q}
                allowedSids={allowedSids}
                onSaved={addAffected}
                onReport={setStatus}
              />
            ))}
          </div>
        )}

        <div>
          <p
            role="status"
            className={`${styles.dialogStatus} ${status?.error ? styles.dialogStatusError : ""}`}
          >
            {status?.text}
          </p>
          <div className={styles.dialogActionsSpread}>
            <Button variant="subtle" onClick={close}>
              Close
            </Button>
            <Button
              leftSection={
                recomputing ? <Loader size={14} /> : <Icon name="calculator" size={14} />
              }
              variant="outline"
              {...inactiveProps(affected.size === 0 || recomputing)}
              onClick={recomputeNow}
            >
              Recompute totals{affected.size ? ` (${affected.size})` : ""}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default MultiGradeDialog;

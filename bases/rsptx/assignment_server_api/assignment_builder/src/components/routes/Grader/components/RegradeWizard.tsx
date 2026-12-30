import { Button, Center, Checkbox, Loader, Modal, Stepper, VisuallyHidden } from "@mantine/core";
import {
  GraderQuestionStats,
  RegradeReport,
  RegradeRequest,
  useRegradeMutation,
  useRegradePreviewMutation
} from "@store/grader/grader.logic.api";
import { ColumnDef } from "@tanstack/react-table";
import React, { useEffect, useMemo, useRef, useState } from "react";

import { DataGrid } from "@/components/ui/DataGrid";
import stepperStyles from "@/components/ui/WizardStepper.module.css";
import { notify } from "@/components/ui/notify";

import styles from "../Grader.module.css";
import { isAutogradeable, questionDisplayName } from "../state/graderSelectors";

import { StudentMultiSelect } from "./StudentMultiSelect";

type RegradeItem = RegradeReport["items"][number];

const STEP_LABELS = ["Options", "Preview"];

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

// The dialog closes once the regrade runs, so a notification, which a screen
// reader announces, says how it went.
const reportRegrade = ({ changed, errors }: RegradeReport) => {
  const changes = changed ? `${plural(changed, "grade")} changed` : "No grades changed";

  if (errors) {
    notify.error(`Regrade finished with ${plural(errors, "error")}. ${changes}.`);
  } else {
    notify.success(`Regrade finished. ${changes}.`);
  }
};

interface RegradeWizardProps {
  visible: boolean;
  onHide: () => void;
  assignmentId: number;
  questions: GraderQuestionStats[];
  selectedQuestionIds: number[];
  onComplete?: (report: RegradeReport) => void;
}

const previewColumns = (questions: GraderQuestionStats[]): ColumnDef<RegradeItem, unknown>[] => [
  { accessorKey: "sid", header: "Student" },
  {
    id: "div_id",
    header: "Question",
    accessorFn: (item) => {
      const question = questions.find((q) => q.name === item.div_id);

      return question ? questionDisplayName(question) : item.div_id;
    }
  },
  { id: "before", header: "Before", cell: ({ row }) => row.original.old_score ?? "—" },
  { id: "after", header: "After", cell: ({ row }) => row.original.new_score ?? "—" },
  {
    id: "note",
    header: "Note",
    cell: ({ row }) => row.original.skipped || row.original.error || ""
  }
];

export const RegradeWizard: React.FC<RegradeWizardProps> = ({
  visible,
  onHide,
  assignmentId,
  questions,
  selectedQuestionIds,
  onComplete
}) => {
  const [step, setStep] = useState(1);
  const [selectedSids, setSelectedSids] = useState<string[]>([]);
  const [overwriteManual, setOverwriteManual] = useState(false);
  const [enforceDeadline, setEnforceDeadline] = useState(true);
  const [recomputeTotals, setRecomputeTotals] = useState(true);
  const [resendAllScoresViaLti, setResendAllScoresViaLti] = useState(false);

  const [preview, { isLoading: previewing }] = useRegradePreviewMutation();
  const [run, { isLoading: running }] = useRegradeMutation();
  const [report, setReport] = useState<RegradeReport | null>(null);

  // Preview and Back each replace the button that was pressed, which would drop
  // keyboard focus out of the dialog. The new step's opening line takes it, and
  // tells a screen reader which step this is.
  const stepIntroRef = useRef<HTMLParagraphElement>(null);
  const stepChanged = useRef(false);

  useEffect(() => {
    if (!stepChanged.current) return;
    stepChanged.current = false;
    stepIntroRef.current?.focus();
  }, [step]);

  const goToStep = (next: number) => {
    stepChanged.current = true;
    setStep(next);
  };

  const stepAnnouncement = (
    <VisuallyHidden>
      Step {step} of {STEP_LABELS.length}: {STEP_LABELS[step - 1]}.{" "}
    </VisuallyHidden>
  );

  const selectedQuestions = useMemo(
    () => questions.filter((q) => selectedQuestionIds.includes(q.id)),
    [questions, selectedQuestionIds]
  );

  const columns = useMemo(() => previewColumns(questions), [questions]);

  const autogradeable = useMemo(
    () => selectedQuestions.filter(isAutogradeable),
    [selectedQuestions]
  );
  const skipped = useMemo(
    () => selectedQuestions.filter((q) => !isAutogradeable(q)),
    [selectedQuestions]
  );

  const autogradeableIds = useMemo(() => autogradeable.map((q) => q.id), [autogradeable]);

  useEffect(() => {
    if (visible) {
      setStep(1);
      setReport(null);
      setResendAllScoresViaLti(false);
    }
  }, [visible]);

  const close = () => {
    setStep(1);
    setReport(null);
    onHide();
  };

  const buildRequest = (): RegradeRequest => ({
    assignment_id: assignmentId,
    question_ids: autogradeableIds,
    sids: selectedSids,
    overwrite_manual: overwriteManual,
    enforce_deadline: enforceDeadline,
    recompute_totals: recomputeTotals,
    resend_all_scores_via_lti: resendAllScoresViaLti
  });

  const toPreview = async () => {
    try {
      const res = await preview(buildRequest()).unwrap();

      setReport(res);
      goToStep(2);
    } catch {
      notify.error("Couldn't preview the regrade. Try again.");
    }
  };

  const doRun = async () => {
    try {
      const res = await run(buildRequest()).unwrap();

      setReport(res);
      reportRegrade(res);
      onComplete?.(res);
      close();
    } catch {
      notify.error("Couldn't run the regrade. Try again.");
    }
  };

  const hasGradeable = autogradeableIds.length > 0;

  const previewRows = useMemo(
    () => (report ? report.items.filter((i) => i.new_score !== i.old_score) : []),
    [report]
  );

  return (
    <Modal
      title="Regrade selected questions"
      opened={visible}
      onClose={close}
      closeButtonProps={{ "aria-label": "Close regrade selected questions dialog" }}
      size="720px"
      centered
    >
      {/* Its steps are buttons that do nothing, and only their styling says
          which is current, so screen readers get the step from each step's
          opening line instead. */}
      <Stepper
        active={step - 1}
        mb="md"
        size="sm"
        className={stepperStyles.stepper}
        aria-hidden="true"
      >
        {STEP_LABELS.map((label) => (
          <Stepper.Step key={label} label={label} />
        ))}
      </Stepper>

      {step === 1 && (
        <div className={styles.dialogStack}>
          <p
            ref={stepIntroRef}
            tabIndex={-1}
            className={`${styles.dialogIntro} ${styles.stepIntro}`}
          >
            {stepAnnouncement}
            {autogradeable.length} of {selectedQuestions.length} selected question
            {selectedQuestions.length === 1 ? "" : "s"} can be auto-graded.
          </p>

          {!hasGradeable && (
            <div className={styles.calloutWarning}>
              None of the selected questions can be auto-graded. Use <strong>Grade manually</strong>{" "}
              to grade them by hand.
            </div>
          )}

          {skipped.length > 0 && hasGradeable && (
            <div className={styles.calloutWarning}>
              {skipped.length} question{skipped.length === 1 ? "" : "s"} will be skipped (not
              auto-gradeable): {skipped.map(questionDisplayName).join(", ")}
            </div>
          )}

          <StudentMultiSelect
            selected={selectedSids}
            onChange={setSelectedSids}
            label="Students (leave empty to regrade the whole class)"
            height={180}
          />

          <div className={styles.fieldStack}>
            <Checkbox
              checked={overwriteManual}
              onChange={(e) => setOverwriteManual(e.currentTarget.checked)}
              label="Overwrite grades entered by hand"
            />
            <Checkbox
              checked={enforceDeadline}
              onChange={(e) => setEnforceDeadline(e.currentTarget.checked)}
              label="Only count answers before the deadline (honors exceptions)"
            />
            <Checkbox
              checked={recomputeTotals}
              onChange={(e) => setRecomputeTotals(e.currentTarget.checked)}
              label="Recompute assignment totals and push to the LMS"
              disabled={resendAllScoresViaLti}
            />
            <Checkbox
              checked={resendAllScoresViaLti}
              onChange={(e) => {
                const checked = e.currentTarget.checked;

                setResendAllScoresViaLti(checked);
                if (checked) setRecomputeTotals(true);
              }}
              label="Resend all scores via LTI (force update even unchanged)"
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className={styles.dialogStack}>
          <p
            ref={stepIntroRef}
            tabIndex={-1}
            className={`${styles.dialogIntro} ${styles.stepIntro}`}
          >
            {stepAnnouncement}
            Preview only. Nothing has been saved yet.
          </p>
          {previewing || !report ? (
            <Center p="xl">
              <Loader />
            </Center>
          ) : (
            <>
              <div className={`${styles.textStrong} ${styles.summaryStrong}`}>
                {report.total} rows &middot; {report.changed} grades will change &middot;{" "}
                {report.skipped_manual} manual skipped &middot; {report.no_submission} no submission
                &middot; {report.errors} errors
              </div>
              {resendAllScoresViaLti && (
                <p>Existing assignment totals will be resent via LTI, even if unchanged.</p>
              )}
              <DataGrid<RegradeItem>
                data={previewRows}
                columns={columns}
                getRowId={(r, i) => `${r.sid}-${r.div_id}-${i}`}
                initialPageSize={8}
                pageSizeOptions={[8, 25, 50]}
                emptyMessage="No grade changes in this preview."
              />
            </>
          )}
        </div>
      )}

      <div className={`${styles.dialogActionsSpread} ${styles.dialogFooterGap}`}>
        <Button variant="subtle" onClick={close}>
          Cancel
        </Button>
        <div className={styles.dialogActions}>
          {step > 1 && (
            <Button variant="outline" onClick={() => goToStep(step - 1)}>
              Back
            </Button>
          )}
          {step === 1 && (
            <Button onClick={toPreview} loading={previewing} disabled={!hasGradeable}>
              Preview
            </Button>
          )}
          {step === 2 && (
            <Button onClick={doRun} loading={running} disabled={!hasGradeable}>
              Run regrade
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default RegradeWizard;

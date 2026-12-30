import { Button, Center, Checkbox, Loader, Tooltip, VisuallyHidden } from "@mantine/core";
import {
  useGetGraderQuestionsQuery,
  useGetScopedGraderAssignmentsQuery,
  useGetScopedGraderQuestionsQuery
} from "@store/grader/grader.logic.api";
import { ColumnDef, FilterFn } from "@tanstack/react-table";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { DataGrid } from "@/components/ui/DataGrid";
import { Icon } from "@/components/ui/Icon";
import { Toolbar } from "@/components/ui/Toolbar/Toolbar";
import { usePersistedPagination } from "@/hooks/usePersistedPagination";
import { isNotFoundError } from "@/utils/apiError";

import styles from "../../Grader.module.css";
import { DeadlineExceptionDialog } from "../../components/DeadlineExceptionDialog";
import { MultiGradeDialog } from "../../components/MultiGradeDialog";
import { RegradeWizard } from "../../components/RegradeWizard";
import { ReleaseGradesControl } from "../../components/ReleaseGradesControl";
import { ThresholdControl } from "../../components/ThresholdControl";
import { GraderViewMode, ViewModeToggle } from "../../components/ViewModeToggle";
import { useViewModeStorage } from "../../hooks/useViewModeStorage";
import {
  effectiveViewMode,
  isAutogradeable,
  questionDisplayName
} from "../../state/graderSelectors";
import { useGraderTourContext } from "../../tour/GraderTourContext";
import { getDemoQuestionsFor } from "../../tour/graderDemoData";

const friendlyType = (t: string) => {
  const map: Record<string, string> = {
    mchoice: "Multiple choice",
    fillintheblank: "Fill in the blank",
    parsonsprob: "Parsons",
    activecode: "Active code",
    shortanswer: "Short answer",
    clickablearea: "Clickable",
    dragndrop: "Drag & drop",
    codelens: "Codelens",
    matching: "Matching",
    webwork: "WeBWorK",
    page: "Reading"
  };

  return map[t] || t;
};

// Types with no notion of a correct answer: what counts is the score on the
// grade, whether a human put it there (short answer) or the reading rule did.
const SCORE_BASED_CORRECT_TYPES = new Set(["shortanswer", "page"]);

const PARTIAL_CREDIT_TYPES = new Set([
  "dragndrop",
  "clickablearea",
  "matching",
  "fillintheblank",
  "parsonsprob",
  "microparsons",
  "hparsons"
]);

const VIEW_MODES = ["cards", "table"] as const satisfies readonly GraderViewMode[];
const VIEW_MODE_STORAGE_KEY = "grader.questionsViewMode";
const PAGINATION_STORAGE_PREFIX = "grader.questionsTable";

type QuestionData = NonNullable<ReturnType<typeof getDemoQuestionsFor>>;
type QuestionRow = QuestionData["questions"][number];

interface QuestionStats {
  attemptsPerStudent: number;
  correctPct: number;
  pointsPct: number;
  usePartial: boolean;
  correctTooltip: string;
  avgTooltip: string;
}

const computeStats = (q: QuestionRow): QuestionStats => {
  const isManual = SCORE_BASED_CORRECT_TYPES.has(q.question_type);
  const usePartial = PARTIAL_CREDIT_TYPES.has(q.question_type) && q.avg_percent != null;

  const correctPct = usePartial
    ? (q.avg_percent ?? 0) * 100
    : q.answered_count > 0
      ? (q.correct_count / q.answered_count) * 100
      : 0;

  const pointsPct = q.points > 0 ? (q.average_score / q.points) * 100 : 0;
  const avgDenominator = q.graded_count ?? 0;
  const attemptsPerStudent = q.answered_count > 0 ? q.total_attempts / q.answered_count : 0;

  const correctTooltip = usePartial
    ? `Mean partial credit across all answers (${q.question_type})`
    : isManual
      ? "Students whose graded score equals the question's max points"
      : "Students who submitted a fully correct answer at least once";
  const avgTooltip = avgDenominator
    ? `Average across ${avgDenominator} graded student${avgDenominator === 1 ? "" : "s"}`
    : "No graded submissions yet";

  return {
    attemptsPerStudent,
    correctPct,
    pointsPct,
    usePartial,
    correctTooltip,
    avgTooltip
  };
};

const numericEquals: FilterFn<QuestionRow> = (row, columnId, value) => {
  if (value == null || value === "") return true;
  return Number(row.getValue(columnId)) === Number(value);
};

export const GraderQuestionsPage: React.FC = () => {
  const { assignmentId } = useParams();
  const id = Number(assignmentId);
  const navigate = useNavigate();
  const { isDemo } = useGraderTourContext();
  const { data: scopedAssignments, isLoading: isRoleLoading } = useGetScopedGraderAssignmentsQuery(
    undefined,
    {
      skip: isDemo
    }
  );
  const anonymous = scopedAssignments?.role === "delegated_grader";
  const {
    data: instructorData,
    error: instructorError,
    isLoading: isInstructorLoading
  } = useGetGraderQuestionsQuery(id, {
    skip: !id || isDemo || scopedAssignments?.role !== "instructor",
    refetchOnMountOrArgChange: true
  });
  const {
    data: anonymousData,
    error: anonymousError,
    isLoading: isAnonymousLoading
  } = useGetScopedGraderQuestionsQuery(id, {
    skip: !id || isDemo || !anonymous,
    refetchOnMountOrArgChange: true
  });
  const realData = anonymous ? anonymousData : instructorData;
  const error = anonymous ? anonymousError : instructorError;
  const isQuestionsLoading =
    (!isDemo && isRoleLoading) || (anonymous ? isAnonymousLoading : isInstructorLoading);
  const data = isDemo ? (getDemoQuestionsFor(id) ?? undefined) : realData;

  useEffect(() => {
    if (isNotFoundError(error)) {
      navigate("/grader", { replace: true });
    }
  }, [error, navigate]);

  const [viewMode, setViewMode] = useViewModeStorage<GraderViewMode>(
    VIEW_MODE_STORAGE_KEY,
    VIEW_MODES,
    "cards"
  );
  const activeViewMode = effectiveViewMode<GraderViewMode>(isDemo, viewMode, "cards");

  const [showRegrade, setShowRegrade] = useState(false);
  const [showExtraTime, setShowExtraTime] = useState(false);
  const [showMultiGrade, setShowMultiGrade] = useState(false);

  const [selectedQuestionIds, setSelectedQuestionIds] = useState<number[]>([]);

  useEffect(() => {
    setSelectedQuestionIds([]);
  }, [id]);

  const selectedQuestions = useMemo(
    () => (data?.questions ?? []).filter((q) => selectedQuestionIds.includes(q.id)),
    [data, selectedQuestionIds]
  );
  const autogradeableCount = useMemo(
    () => selectedQuestions.filter(isAutogradeable).length,
    [selectedQuestions]
  );
  const hasSelection = selectedQuestionIds.length > 0;

  // "Select all" disables itself and "Clear" disappears once used, which would
  // drop keyboard focus to the page; each hands focus to the control that
  // undoes it.
  const selectAllButtonRef = useRef<HTMLButtonElement>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const clearSelectionRef = useRef<HTMLButtonElement>(null);
  const focusAfterSelection = useRef<"clear" | "select-all" | null>(null);

  useEffect(() => {
    const target = focusAfterSelection.current;

    if (!target) return;
    focusAfterSelection.current = null;
    if (target === "clear") {
      clearSelectionRef.current?.focus();
    } else {
      (selectAllButtonRef.current ?? selectAllCheckboxRef.current)?.focus();
    }
  }, [selectedQuestionIds]);

  const toggleSelected = (qid: number) =>
    setSelectedQuestionIds((prev) =>
      prev.includes(qid) ? prev.filter((x) => x !== qid) : [...prev, qid]
    );

  const typeOptions = useMemo(() => {
    if (!data) return [] as { label: string; value: string }[];
    const unique = Array.from(new Set(data.questions.map((q) => q.question_type)));

    return unique
      .map((t) => ({ label: friendlyType(t), value: t }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [data]);

  // TODO(eslint): Stabilize the fallback collection without changing loading behavior.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allQuestions = data?.questions ?? [];

  const [pagination, setPagination] = usePersistedPagination(PAGINATION_STORAGE_PREFIX, {
    rowCount: allQuestions.length,
    resetKey: id
  });

  const columns = useMemo<ColumnDef<QuestionRow, unknown>[]>(
    () => [
      {
        id: "select",
        enableSorting: false,
        enableColumnFilter: false,
        meta: { headerStyle: { width: 48 }, hiddenHeaderLabel: "Select questions" },
        header: () =>
          !anonymous && (
            <Checkbox
              ref={selectAllCheckboxRef}
              aria-label="Select all questions"
              checked={
                selectedQuestionIds.length === allQuestions.length && allQuestions.length > 0
              }
              onChange={(e) => {
                if (e.currentTarget.checked) {
                  setSelectedQuestionIds(allQuestions.map((q) => q.id));
                } else {
                  setSelectedQuestionIds([]);
                }
              }}
            />
          ),
        cell: ({ row }) =>
          !anonymous && (
            <span data-tour="grader-question-select" style={{ display: "inline-flex" }}>
              <Checkbox
                aria-label={`Select ${questionDisplayName(row.original)}`}
                checked={selectedQuestionIds.includes(row.original.id)}
                onChange={() => toggleSelected(row.original.id)}
                onClick={(event) => event.stopPropagation()}
              />
            </span>
          )
      },
      {
        id: "name",
        accessorFn: questionDisplayName,
        header: "Name",
        filterFn: "includesString",
        meta: { filter: { variant: "text", placeholder: "Search name" } },
        // The row is clickable too, but only a link reaches keyboard and screen
        // reader users.
        cell: ({ row }) => (
          <Link
            to={`/grader/${id}/questions/${row.original.id}`}
            className={`${styles.cellName} ${styles.rowLink}`}
          >
            {questionDisplayName(row.original)}
          </Link>
        )
      },
      {
        accessorKey: "question_type",
        header: "Type",
        filterFn: "equals",
        meta: {
          headerStyle: { width: 200 },
          filter: { variant: "select", placeholder: "Any", options: typeOptions }
        },
        cell: ({ row }) => (
          <span className={`${styles.qTypeChip} ${styles[row.original.question_type] || ""}`}>
            {friendlyType(row.original.question_type)}
          </span>
        )
      },
      {
        accessorKey: "answered_count",
        header: "Students attempted",
        filterFn: numericEquals,
        meta: {
          headerStyle: { width: 130 },
          align: "right",
          cellClassName: "numeric",
          filter: { variant: "numeric", placeholder: "=" }
        },
        cell: ({ row }) => (
          <span className={styles.iconText}>
            <Icon name="users" className={styles.metaIcon} />
            <strong>{row.original.answered_count}</strong>
          </span>
        )
      },
      {
        id: "attempts_per_student",
        header: "Attempts / student",
        accessorFn: (row) => (row.answered_count > 0 ? row.total_attempts / row.answered_count : 0),
        enableColumnFilter: false,
        meta: {
          headerStyle: { width: 160 },
          align: "right",
          cellClassName: "numeric"
        },
        cell: ({ row }) => {
          const stats = computeStats(row.original);

          return (
            <span title="Average number of attempts among students who attempted the question">
              <strong>{stats.attemptsPerStudent.toFixed(1)}</strong>{" "}
            </span>
          );
        }
      },
      {
        accessorKey: "average_score",
        header: "Average",
        enableColumnFilter: false,
        meta: { headerStyle: { width: 140 }, align: "right", cellClassName: "numeric" },
        cell: ({ row }) => {
          const stats = computeStats(row.original);

          return (
            <span title={stats.avgTooltip}>
              <strong className={styles.cellStrong}>{row.original.average_score}</strong>
              <span className={styles.cellSubtle}> / {row.original.points}</span>
            </span>
          );
        }
      },
      {
        accessorKey: "points",
        header: "Points",
        filterFn: numericEquals,
        meta: {
          headerStyle: { width: 110 },
          align: "right",
          cellClassName: "numeric",
          filter: { variant: "numeric", placeholder: "=" }
        },
        cell: ({ row }) => <strong className={styles.cellStrong}>{row.original.points}</strong>
      },
      {
        id: "percent",
        header: "% correct",
        accessorFn: (row) => row.correct_count,
        sortingFn: "basic",
        enableColumnFilter: false,
        meta: { headerStyle: { width: 150 }, align: "right", cellClassName: "numeric" },
        cell: ({ row }) => {
          const stats = computeStats(row.original);

          return (
            <div className={styles.percentCell}>
              <span title={stats.correctTooltip}>
                {Math.round(stats.correctPct)}% {stats.usePartial ? "credit" : "correct"}
              </span>
              <div className={styles.progress} style={{ marginTop: 0 }}>
                <div
                  className={styles.progressBar}
                  style={{ width: `${Math.min(100, Math.max(0, stats.pointsPct))}%` }}
                />
              </div>
            </div>
          );
        }
      },
      {
        id: "chevron",
        header: "",
        enableSorting: false,
        enableColumnFilter: false,
        meta: { headerStyle: { width: 60 }, align: "center", hiddenHeaderLabel: "Open" },
        cell: () => <Icon name="angle-right" className={styles.cellLink} />
      }
    ],
    [anonymous, selectedQuestionIds, allQuestions, typeOptions, id]
  );

  if (!data && isQuestionsLoading) {
    return (
      <Center
        className={styles.loadingWrap}
        role="status"
        aria-live="polite"
        aria-label="Loading questions"
      >
        <Loader />
      </Center>
    );
  }

  if (!data) {
    return (
      <div className={styles.emptyState}>
        <Icon name="exclamation-triangle" size={30} className={styles.emptyStateIconWarn} />
        <h3>Couldn't load questions. Refresh the page.</h3>
      </div>
    );
  }

  if (!data.questions.length) {
    return (
      <div className={styles.emptyState}>
        <h3>No gradable questions in this assignment</h3>
      </div>
    );
  }

  const viewToggle = (
    <ViewModeToggle
      value={activeViewMode}
      onChange={setViewMode}
      ariaLabel="Toggle questions view"
      tourId="grader-questions-view-toggle"
      disabled={isDemo}
    />
  );

  const toolbar = (
    <Toolbar
      className={styles.toolbar}
      start={
        <>
          {!anonymous && activeViewMode === "cards" && (
            <Button
              ref={selectAllButtonRef}
              variant="default"
              size="xs"
              disabled={selectedQuestionIds.length === data.questions.length}
              onClick={() => {
                focusAfterSelection.current = "clear";
                setSelectedQuestionIds(data.questions.map((q) => q.id));
              }}
            >
              Select all
            </Button>
          )}
          {!anonymous && (
            <Tooltip label="Select at least one question" position="bottom" disabled={hasSelection}>
              <Button
                leftSection={<Icon name="refresh" size={14} />}
                variant="default"
                size="xs"
                disabled={!hasSelection}
                onClick={() => setShowRegrade(true)}
                data-tour="grader-regrade-button"
              >
                Regrade…
              </Button>
            </Tooltip>
          )}
          {!anonymous && (
            <Tooltip label="Select at least one question" position="bottom" disabled={hasSelection}>
              <Button
                leftSection={<Icon name="pencil" size={14} />}
                variant="default"
                size="xs"
                disabled={!hasSelection}
                onClick={() => setShowMultiGrade(true)}
                data-tour="grader-multigrade-button"
              >
                Grade manually…
              </Button>
            </Tooltip>
          )}
          {!anonymous && (
            <Button
              leftSection={<Icon name="clock" size={14} />}
              variant="default"
              size="xs"
              onClick={() => setShowExtraTime(true)}
            >
              Deadline accommodations…
            </Button>
          )}
          {!anonymous && hasSelection && (
            <span className={styles.selectionChip}>
              {selectedQuestionIds.length} selected
              {selectedQuestionIds.length > autogradeableCount && (
                <span className={styles.selectionWarning}>
                  {selectedQuestionIds.length - autogradeableCount} not auto-gradeable
                </span>
              )}
              <button
                ref={clearSelectionRef}
                type="button"
                aria-label="Clear selection"
                onClick={() => {
                  focusAfterSelection.current = "select-all";
                  setSelectedQuestionIds([]);
                }}
              >
                Clear
              </button>
            </span>
          )}
        </>
      }
      end={
        <>
          {!isDemo && !anonymous && <ThresholdControl assignmentId={id} />}
          {!isDemo && !anonymous && <ReleaseGradesControl assignmentId={id} />}
          {viewToggle}
        </>
      }
    />
  );

  const dialogs = (
    <>
      {!anonymous && (
        <RegradeWizard
          visible={showRegrade}
          onHide={() => setShowRegrade(false)}
          assignmentId={id}
          questions={data.questions}
          selectedQuestionIds={selectedQuestionIds}
        />
      )}
      {!anonymous && (
        <MultiGradeDialog
          visible={showMultiGrade}
          onHide={() => setShowMultiGrade(false)}
          assignmentId={id}
          questions={selectedQuestions}
        />
      )}
      {!anonymous && (
        <DeadlineExceptionDialog
          visible={showExtraTime}
          onHide={() => setShowExtraTime(false)}
          assignmentId={id}
        />
      )}
    </>
  );

  if (activeViewMode === "table") {
    return (
      <>
        {toolbar}
        {dialogs}
        <DataGrid<QuestionRow>
          data={data.questions}
          columns={columns}
          getRowId={(r) => String(r.id)}
          onRowClick={(row) => navigate(`/grader/${id}/questions/${row.id}`)}
          enableColumnFilters
          filterResultsLabel="questions"
          tableFrameClassName={styles.tableWrap}
          enableSortingRemoval={false}
          pagination={pagination}
          onPaginationChange={setPagination}
          ariaLabel="Questions"
          emptyMessage="No questions match the current filters."
          data-tour="grader-question-grid"
        />
      </>
    );
  }

  return (
    <>
      {toolbar}
      {dialogs}
      <section className={styles.grid} aria-label="Questions" data-tour="grader-question-grid">
        {data.questions.map((q) => {
          const stats = computeStats(q);
          const selected = selectedQuestionIds.includes(q.id);
          const cardId = `grader-question-${q.id}`;

          return (
            <div
              key={q.id}
              className={`${styles.cardSelectable} ${selected ? styles.cardSelected : ""}`}
            >
              {!anonymous && (
                <span className={styles.cardCheckbox} data-tour="grader-question-select">
                  <Checkbox
                    aria-label={`Select ${questionDisplayName(q)}`}
                    checked={selected}
                    onChange={() => toggleSelected(q.id)}
                    onClick={(event) => event.stopPropagation()}
                  />
                </span>
              )}
              <button
                data-tour="grader-question-card"
                className={styles.card}
                onClick={() => navigate(`/grader/${id}/questions/${q.id}`)}
                aria-label={`Grade ${questionDisplayName(q)}`}
                // The label replaces the card's contents, so the type and the
                // numbers are read as its description instead.
                aria-describedby={`${cardId}-type ${cardId}-counts ${cardId}-scores`}
              >
                <div className={`${styles.cardTitle} ${styles.cardTitleSpread}`}>
                  <span className={styles.cardTitleText} title={questionDisplayName(q)}>
                    {questionDisplayName(q)}
                  </span>
                  <span
                    id={`${cardId}-type`}
                    className={`${styles.qTypeChip} ${styles[q.question_type] || ""}`}
                  >
                    {friendlyType(q.question_type)}
                  </span>
                </div>
                <div id={`${cardId}-counts`} className={styles.metaRow}>
                  <span
                    data-tour="grader-q-answered"
                    title="Distinct students who submitted at least one attempt"
                  >
                    <Icon name="users" size={14} /> <strong>{q.answered_count}</strong> students
                    attempted
                  </span>
                  {/* Spaces keep the numbers apart when read as the card's
                      description; the flex row does not show them. */}{" "}
                  <span
                    data-tour="grader-q-attempts"
                    title="Average number of attempts among students who attempted the question"
                  >
                    <Icon name="history" size={14} />{" "}
                    <strong>{stats.attemptsPerStudent.toFixed(1)}</strong> attempts / student
                  </span>
                </div>
                <div id={`${cardId}-scores`} className={styles.metaRow}>
                  <span data-tour="grader-q-average" title={stats.avgTooltip}>
                    {/* The star alone marks this as the average. */}
                    <Icon name="star" size={14} /> <VisuallyHidden>Average score</VisuallyHidden>{" "}
                    <strong>{q.average_score}</strong> / {q.points}
                  </span>{" "}
                  <span data-tour="grader-q-percent" title={stats.correctTooltip}>
                    {Math.round(stats.correctPct)}% {stats.usePartial ? "credit" : "correct"}
                  </span>
                </div>
                <div className={styles.progress} data-tour="grader-q-progress">
                  <div
                    className={styles.progressBar}
                    style={{ width: `${Math.min(100, Math.max(0, stats.pointsPct))}%` }}
                  />
                </div>
              </button>
            </div>
          );
        })}
      </section>
    </>
  );
};

export default GraderQuestionsPage;

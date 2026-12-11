import {
  Anchor,
  Button,
  Center,
  Loader,
  Table,
  Text,
  TextInput,
  UnstyledButton
} from "@mantine/core";
import type { GradebookAssignment, GradebookStudent } from "@store/grader/grader.logic.api";
import { gradebookCsvFilename, useGetGradebookQuery } from "@store/grader/grader.logic.api";
import React, { useMemo, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { MultiSelect } from "@/components/ui/Pickers";
import { Toolbar } from "@/components/ui/Toolbar/Toolbar";

import { ErrorState } from "../../../AssignmentBuilder/components/ErrorState/ErrorState";
import styles from "../../Grader.module.css";
import { GradebookCellDialog } from "../../components/GradebookCellDialog";
import { GradebookLateWorkDialog } from "../../components/GradebookLateWorkDialog";
import { GradebookUnitsToggle } from "../../components/GradebookUnitsToggle";
import {
  assignmentAverage,
  buildCellLookup,
  classTotalAverage,
  columnUnitLabel,
  displayScore,
  filterAssignments,
  filterStudents,
  formatScore,
  getCell,
  gradebookToCsv,
  studentTotalDisplay
} from "../../state/gradebookSelectors";

interface OpenCell {
  assignment: GradebookAssignment;
  student: GradebookStudent;
}

type GradebookSort =
  | { column: "student"; direction: "asc" | "desc" }
  | { column: "assignment"; assignmentId: number; direction: "asc" | "desc" };

export const GraderGradebookPage: React.FC = () => {
  const { data, isLoading, isError, refetch } = useGetGradebookQuery();
  const [studentQuery, setStudentQuery] = useState("");
  const [selectedAssignmentIds, setSelectedAssignmentIds] = useState<string[]>([]);
  // Each dialog keeps what it last showed after it closes. Clearing it would
  // unmount the modal at once, and the modal could then not hand focus back to
  // the button that opened it.
  const [openCell, setOpenCell] = useState<OpenCell | null>(null);
  const [cellDialogOpened, setCellDialogOpened] = useState(false);
  const [lateAssignment, setLateAssignment] = useState<GradebookAssignment | null>(null);
  const [lateDialogOpened, setLateDialogOpened] = useState(false);
  const [sort, setSort] = useState<GradebookSort>({ column: "student", direction: "asc" });

  const lookup = useMemo(() => buildCellLookup(data?.cells ?? []), [data?.cells]);
  // Scores read as a percent of each assignment unless the course opted into raw
  // points; until the data lands there is nothing to show either way.
  const showPoints = !!data?.show_points;
  const courseName = window.eBookConfig?.course ?? "course";
  const csvFilename = gradebookCsvFilename(courseName);

  // TODO(eslint): Stabilize fallback collections without changing loading behavior.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allAssignments = data?.assignments ?? [];
  // TODO(eslint): Stabilize fallback collections without changing loading behavior.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allStudents = data?.students ?? [];

  const assignments = useMemo(
    () => filterAssignments(allAssignments, selectedAssignmentIds.map(Number)),
    [allAssignments, selectedAssignmentIds]
  );
  const students = useMemo(
    () => filterStudents(allStudents, studentQuery),
    [allStudents, studentQuery]
  );
  const sortedStudents = useMemo(() => {
    const direction = sort.direction === "asc" ? 1 : -1;

    return [...students].sort((left, right) => {
      if (sort.column === "student") {
        const leftName = left.sort_name ?? left.name ?? left.sid;
        const rightName = right.sort_name ?? right.name ?? right.sid;

        return leftName.localeCompare(rightName, undefined, { sensitivity: "base" }) * direction;
      }
      const leftScore = getCell(lookup, left.sid, sort.assignmentId)?.score;
      const rightScore = getCell(lookup, right.sid, sort.assignmentId)?.score;

      // Missing work stays at the bottom in either direction
      if (leftScore == null && rightScore == null) return 0;
      if (leftScore == null) return 1;
      if (rightScore == null) return -1;
      if (leftScore === rightScore) {
        return (left.sort_name ?? left.name).localeCompare(right.sort_name ?? right.name);
      }
      return (leftScore - rightScore) * direction;
    });
  }, [lookup, sort, students]);

  const assignmentOptions = useMemo(
    () => allAssignments.map((a) => ({ value: String(a.id), label: a.name })),
    [allAssignments]
  );

  const toggleStudentSort = () =>
    setSort((current) => ({
      column: "student",
      direction: current.column === "student" && current.direction === "asc" ? "desc" : "asc"
    }));
  const toggleAssignmentSort = (assignmentId: number) =>
    setSort((current) => ({
      column: "assignment",
      assignmentId,
      direction:
        current.column === "assignment" &&
        current.assignmentId === assignmentId &&
        current.direction === "asc"
          ? "desc"
          : "asc"
    }));
  const sortIndicator = (column: "student" | "assignment", assignmentId?: number) => {
    const active =
      sort.column === column &&
      (column === "student" ||
        (sort.column === "assignment" && sort.assignmentId === assignmentId));

    // The header's aria-sort already tells a screen reader the order.
    return active ? <span aria-hidden="true">{sort.direction === "asc" ? " ↑" : " ↓"}</span> : null;
  };

  if (!data && isLoading) {
    return (
      <Center className={styles.loadingWrap}>
        <Loader />
      </Center>
    );
  }

  if (!data && isError) {
    return (
      <ErrorState
        title="Could not load the gradebook"
        message="Something went wrong while fetching grades for this course."
        retryLabel="Try again"
        onRetry={refetch}
      />
    );
  }

  const exportCurrentView = () => {
    const csv = gradebookToCsv(sortedStudents, assignments, lookup, showPoints);
    const url = window.URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");

    link.href = url;
    link.download = csvFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const exportButton = (
    <Button
      onClick={exportCurrentView}
      leftSection={<Icon name="download" size={14} />}
      variant="light"
      size="xs"
    >
      Export CSV
    </Button>
  );

  if (allAssignments.length === 0 || allStudents.length === 0) {
    return (
      <>
        <Toolbar
          className={styles.toolbar}
          start={<span className={styles.cellStrong}>Gradebook</span>}
          end={exportButton}
        />
        <div className={styles.emptyState}>
          <Icon name="inbox" size={30} className={styles.emptyStateIcon} />
          <h3>Nothing to grade yet</h3>
          <p>Once students submit work for an assignment, their scores appear here.</p>
        </div>
      </>
    );
  }

  // Only the columns on screen are added up, so a filtered gradebook totals what
  // it shows rather than something the reader cannot see.
  const columnsFiltered = assignments.length !== allAssignments.length;

  const openCellScore = openCell
    ? (getCell(lookup, openCell.student.sid, openCell.assignment.id) ?? null)
    : null;

  return (
    <>
      <Toolbar
        className={styles.toolbar}
        start={
          <>
            <TextInput
              size="xs"
              placeholder="Filter students"
              aria-label="Filter students by name, username, or email"
              value={studentQuery}
              onChange={(e) => setStudentQuery(e.currentTarget.value)}
              leftSection={<Icon name="search" size={14} />}
              className={styles.gradebookFilterInput}
            />
            <MultiSelect
              size="xs"
              placeholder={selectedAssignmentIds.length ? undefined : "All assignments"}
              aria-label="Filter assignment columns by name"
              data={assignmentOptions}
              value={selectedAssignmentIds}
              onChange={setSelectedAssignmentIds}
              searchable
              clearable
              className={styles.gradebookFilterSelect}
            />
          </>
        }
        end={
          <>
            <GradebookUnitsToggle showPoints={showPoints} />
            {exportButton}
          </>
        }
      />

      <Text size="xs" c="dimmed" className={styles.gradebookFilterSummary}>
        Showing {students.length} of {allStudents.length}{" "}
        {allStudents.length === 1 ? "student" : "students"} and {assignments.length} of{" "}
        {allAssignments.length} {allAssignments.length === 1 ? "assignment" : "assignments"}. Click
        any grade to see that student&rsquo;s score on each question.
      </Text>

      {students.length === 0 || assignments.length === 0 ? (
        <div className={styles.emptyState}>
          <Icon name="filter" size={30} className={styles.emptyStateIcon} />
          <h3>Nothing matches these filters</h3>
          <p>Clear the student or assignment filter to see the rest of the gradebook.</p>
        </div>
      ) : (
        <div className={styles.gradebookWrap}>
          <Table stickyHeader highlightOnHover verticalSpacing="xs" aria-label="Gradebook">
            <Table.Thead>
              <Table.Tr>
                <Table.Th
                  className={styles.gradebookStudentHead}
                  aria-sort={
                    sort.column === "student"
                      ? sort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  {/* A screen reader names the column after everything in its
                      header cell, so each button there is named by its visible
                      text and nothing more. */}
                  <UnstyledButton onClick={toggleStudentSort}>
                    Student{sortIndicator("student")}
                  </UnstyledButton>
                </Table.Th>
                {assignments.map((a) => (
                  <Table.Th
                    key={a.id}
                    className={styles.gradebookNumHead}
                    aria-sort={
                      sort.column === "assignment" && sort.assignmentId === a.id
                        ? sort.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <div className={styles.gradebookHeaderActions}>
                      <UnstyledButton onClick={() => toggleAssignmentSort(a.id)}>
                        <span className={styles.gradebookColName}>
                          {a.name}
                          {sortIndicator("assignment", a.id)}
                        </span>
                        <span className={styles.cellSubtle}>
                          {columnUnitLabel(a.points, showPoints)}
                        </span>
                      </UnstyledButton>
                      {a.kind !== "practice" && (
                        <UnstyledButton
                          className={styles.gradebookLateButton}
                          onClick={() => {
                            setLateAssignment(a);
                            setLateDialogOpened(true);
                          }}
                          aria-label="Late work"
                          title="Show students with late work"
                        >
                          <Icon name="clock" size={13} />
                        </UnstyledButton>
                      )}
                    </div>
                  </Table.Th>
                ))}
                <Table.Th className={styles.gradebookNumHead}>
                  {columnsFiltered ? "Total (shown)" : "Total"}
                  {!showPoints && <span className={styles.cellSubtle}> %</span>}
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {sortedStudents.map((student) => (
                <Table.Tr key={student.sid}>
                  <Table.Th scope="row" className={styles.gradebookStudentCell}>
                    <div>{student.sort_name ?? student.name}</div>
                    {student.email && <div className={styles.cellSubtle}>{student.email}</div>}
                    <Anchor
                      className={styles.gradebookStudentUsername}
                      href={`/assignment/student/studentreport?id=${encodeURIComponent(student.sid)}`}
                      title={`Open student report for ${student.name}`}
                    >
                      {student.sid}
                    </Anchor>
                  </Table.Th>
                  {assignments.map((a) => {
                    const cell = getCell(lookup, student.sid, a.id);
                    const shown = displayScore(cell?.score, a.points, showPoints);
                    const score = formatScore(shown);
                    // The name starts with the score on screen, so a screen reader
                    // reads the grade and a speech user can say what they see.
                    const cellLabel = [
                      shown == null ? "No score" : score,
                      student.name,
                      a.name,
                      ...(cell?.manual_total ? ["total entered by hand"] : []),
                      "show details"
                    ].join(", ");

                    return (
                      <Table.Td key={a.id} className={styles.gradebookNumCell}>
                        {a.kind === "practice" ? (
                          <span title="Spaced practice score">{score}</span>
                        ) : (
                          <UnstyledButton
                            className={`${styles.gradebookCellButton} ${
                              cell?.manual_total ? styles.gradebookCellManual : ""
                            }`}
                            onClick={() => {
                              setOpenCell({ assignment: a, student });
                              setCellDialogOpened(true);
                            }}
                            aria-label={cellLabel}
                            title={
                              cell?.manual_total
                                ? "Manual total — click for the question breakdown"
                                : "Click for the question breakdown"
                            }
                          >
                            <span>{score}</span>
                            {cell?.manual_total && (
                              <span className={styles.gradebookManualDot} aria-hidden="true" />
                            )}
                          </UnstyledButton>
                        )}
                      </Table.Td>
                    );
                  })}
                  <Table.Td className={`${styles.gradebookNumCell} ${styles.gradebookTotalCell}`}>
                    {formatScore(studentTotalDisplay(lookup, assignments, student.sid, showPoints))}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
            <Table.Tfoot>
              <Table.Tr className={styles.gradebookAvgRow}>
                <Table.Th scope="row" className={styles.gradebookStudentCell}>
                  Class average
                </Table.Th>
                {assignments.map((a) => (
                  <Table.Td key={a.id} className={styles.gradebookNumCell}>
                    {formatScore(
                      displayScore(assignmentAverage(data?.cells ?? [], a.id), a.points, showPoints)
                    )}
                  </Table.Td>
                ))}
                <Table.Td className={styles.gradebookNumCell}>
                  {formatScore(classTotalAverage(lookup, assignments, allStudents, showPoints))}
                </Table.Td>
              </Table.Tr>
            </Table.Tfoot>
          </Table>
        </div>
      )}

      <GradebookCellDialog
        opened={cellDialogOpened}
        onClose={() => setCellDialogOpened(false)}
        assignment={openCell?.assignment ?? null}
        student={openCell?.student ?? null}
        score={openCellScore?.score ?? null}
        manual={!!openCellScore?.manual_total}
      />
      <GradebookLateWorkDialog
        opened={lateDialogOpened}
        onClose={() => setLateDialogOpened(false)}
        assignment={lateAssignment}
      />
    </>
  );
};

export default GraderGradebookPage;

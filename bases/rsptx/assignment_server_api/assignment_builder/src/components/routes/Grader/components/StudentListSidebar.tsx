import { Button, Checkbox, Popover, Progress, TextInput, VisuallyHidden } from "@mantine/core";
import { GraderStudentAnswer, LateStudent } from "@store/grader/grader.logic.api";
import React, { useMemo, useRef } from "react";

import { Icon } from "@/components/ui/Icon";
import { useSearchAnnouncement } from "@/hooks/useSearchAnnouncement";
import { formatInTimezone } from "@/utils/courseTimezone";
import { parseUTCDate } from "@/utils/date";

import {
  getQuestionProgress,
  getStudentStatus,
  statusColor,
  statusIcon,
  statusLabel,
  studentDisplayName,
  StudentGradingStatus
} from "../state/graderSelectors";

import styles from "./StudentListSidebar.module.css";

interface Props {
  answers: ReadonlyArray<GraderStudentAnswer>;
  question?: { autograde?: string };
  activeSid?: string;
  dirtySids?: ReadonlySet<string>;
  lateStudentsBySid?: ReadonlyMap<string, LateStudent>;
  assignmentDueDate?: string | null;
  courseTimezone?: string;
  deadlineEnforced?: boolean;
  onSelect: (sid: string) => void;
  hideFullCredit: boolean;
  onToggleHideFullCredit: (v: boolean) => void;
  hideUnanswered: boolean;
  onToggleHideUnanswered: (v: boolean) => void;
}

export const StudentListSidebar: React.FC<Props> = ({
  answers,
  question,
  activeSid,
  dirtySids,
  lateStudentsBySid,
  assignmentDueDate,
  courseTimezone = "UTC",
  deadlineEnforced,
  onSelect,
  hideFullCredit,
  onToggleHideFullCredit,
  hideUnanswered,
  onToggleHideUnanswered
}) => {
  const listInstructionsId = "grader-student-list-instructions";
  const [filter, setFilter] = React.useState("");
  const [filtersOpened, setFiltersOpened] = React.useState(false);
  const filterButtonRef = useRef<HTMLButtonElement | null>(null);
  const progress = useMemo(
    () => getQuestionProgress(answers, question, { dirtySids }),
    [answers, question, dirtySids]
  );
  const activeFilterCount = Number(hideFullCredit) + Number(hideUnanswered);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();

    return answers.filter((a) => {
      if (hideFullCredit && a.score != null && a.score >= a.max_points) return false;
      if (hideUnanswered && a.attempts === 0) return false;
      if (!q) return true;
      return (
        studentDisplayName(a).toLowerCase().includes(q) ||
        (!a.anonymous && a.sid.toLowerCase().includes(q))
      );
    });
  }, [answers, filter, hideFullCredit, hideUnanswered]);
  const filterStatus = useSearchAnnouncement(
    `${filtered.length} of ${answers.length} students shown.`,
    filter
  );

  const listRef = useRef<HTMLUListElement | null>(null);
  const focusableSid = filtered.some((answer) => answer.sid === activeSid)
    ? activeSid
    : filtered[0]?.sid;

  const handleOptionKeyDown = (event: React.KeyboardEvent<HTMLLIElement>, sid: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(sid);
      return;
    }

    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;

    const options = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[role='option']") ?? []
    );
    const currentIndex = options.indexOf(event.currentTarget);

    if (currentIndex < 0 || options.length === 0) return;

    event.preventDefault();

    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? options.length - 1
          : event.key === "ArrowDown"
            ? Math.min(currentIndex + 1, options.length - 1)
            : Math.max(currentIndex - 1, 0);
    const nextOption = options[nextIndex];
    const nextSid = nextOption.dataset.sid;

    nextOption.focus();
    if (nextSid && nextSid !== sid) onSelect(nextSid);
  };

  const handleFilterKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !filtersOpened) return;

    event.preventDefault();
    event.stopPropagation();
    setFiltersOpened(false);
    filterButtonRef.current?.focus();
  };

  return (
    <aside className={styles.sidebar} data-tour="grader-student-sidebar" aria-label="Students">
      <header className={styles.header}>
        <div className={styles.headerRow}>
          <strong>Students</strong>
          <span className={styles.counter}>
            <span aria-hidden="true">
              {progress.graded + progress.autograded} / {progress.total}
            </span>
            <VisuallyHidden>
              {progress.graded + progress.autograded} of {progress.total} students graded
            </VisuallyHidden>
          </span>
        </div>
        {assignmentDueDate && (
          <div className={styles.deadline} title="Assignment deadline in the course timezone">
            <Icon name="calendar" size={13} />
            <span>
              Deadline: <strong>{formatUtcInTimezone(assignmentDueDate, courseTimezone)}</strong>
              {deadlineEnforced === false && " (not enforced)"}
            </span>
          </div>
        )}
        <Progress
          value={progress.donePct}
          size={4}
          color="brand"
          className={styles.progressTrack}
          aria-label={`Progress: ${Math.round(progress.donePct)} percent done`}
        />
        <div className={styles.legendRow}>
          <Legend status="graded" count={progress.graded} />
          <Legend status="autograded" count={progress.autograded} />
          <Legend status="pending" count={progress.pending} />
          {progress.noSubmission > 0 && (
            <Legend status="no_submission" count={progress.noSubmission} />
          )}
        </div>
        <div className={styles.controls}>
          <TextInput
            value={filter}
            onChange={(e) => setFilter(e.currentTarget.value)}
            placeholder="Search students…"
            aria-label="Search students"
            leftSection={<Icon name="search" size={14} />}
            size="xs"
          />
          <Popover
            width="target"
            position="bottom-start"
            shadow="md"
            opened={filtersOpened}
            onChange={setFiltersOpened}
          >
            <Popover.Target>
              <Button
                ref={filterButtonRef}
                variant={activeFilterCount > 0 ? "light" : "default"}
                size="xs"
                fullWidth
                leftSection={
                  <Icon name={activeFilterCount > 0 ? "filter-fill" : "filter"} size={13} />
                }
                aria-label={`Student filters, ${activeFilterCount} active`}
                onClick={() => setFiltersOpened((opened) => !opened)}
                onKeyDown={handleFilterKeyDown}
              >
                Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
              </Button>
            </Popover.Target>
            <Popover.Dropdown onKeyDown={handleFilterKeyDown}>
              <div className={styles.filterOptions}>
                <Checkbox
                  checked={hideFullCredit}
                  onChange={(e) => onToggleHideFullCredit(e.currentTarget.checked)}
                  label="Hide students with full credit"
                  size="xs"
                />
                <Checkbox
                  checked={hideUnanswered}
                  onChange={(e) => onToggleHideUnanswered(e.currentTarget.checked)}
                  label="Hide students with no submission"
                  size="xs"
                />
              </div>
            </Popover.Dropdown>
          </Popover>
        </div>
      </header>

      <VisuallyHidden
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="student-filter-status"
      >
        {filterStatus}
      </VisuallyHidden>
      <VisuallyHidden id={listInstructionsId}>
        Use Up and Down Arrow keys to move between students. Use Home or End to jump to the first or
        last student.
      </VisuallyHidden>
      <ul
        ref={listRef}
        role="listbox"
        aria-label="Students"
        aria-describedby={listInstructionsId}
        className={styles.list}
      >
        {filtered.length === 0 && <li className={styles.empty}>No students match the filter.</li>}
        {filtered.map((a) => {
          const status = getStudentStatus(a, question, { dirtySids });
          const active = a.sid === activeSid;
          const lateStudent = lateStudentsBySid?.get(a.sid);
          const late = lateStudent != null;
          const lateTitle = lateStudent ? getLateWorkTitle(lateStudent, courseTimezone) : undefined;

          return (
            <li
              key={a.sid}
              role="option"
              aria-selected={active}
              data-sid={a.sid}
              data-tour={active ? "grader-active-student" : undefined}
              title={lateTitle}
              className={`${styles.item} ${active ? styles.active : ""} ${late ? styles.late : ""}`}
              onClick={() => onSelect(a.sid)}
              tabIndex={a.sid === focusableSid ? 0 : -1}
              onKeyDown={(event) => handleOptionKeyDown(event, a.sid)}
            >
              <StatusDot status={status} />
              <div className={styles.itemBody}>
                <div className={styles.itemNameRow}>
                  <div className={styles.itemName}>{studentDisplayName(a)}</div>
                  {late && (
                    <span className={styles.lateBadge} title={lateTitle}>
                      Late
                    </span>
                  )}
                </div>
                <div className={styles.itemMeta}>
                  {!a.anonymous && <span className={styles.itemSid}>{a.sid}</span>}
                  {!a.anonymous && <span>·</span>}
                  <span>{a.score != null ? `${a.score}/${a.max_points}` : "—"}</span>
                </div>
              </div>
              {active && <Icon name="angle-right" size={12} className={styles.itemChevron} />}
            </li>
          );
        })}
      </ul>
    </aside>
  );
};

const formatUtcInTimezone = (value: string, timeZone: string): string =>
  formatInTimezone(parseUTCDate(value), timeZone);

const getLateWorkTitle = (student: LateStudent, timeZone: string): string => {
  const extension = student.extension_days
    ? `\nExtension: ${student.extension_days} day${student.extension_days === 1 ? "" : "s"}`
    : "";

  return [
    "Late work",
    `Effective deadline: ${formatUtcInTimezone(student.effective_due_date, timeZone)}${extension}`,
    `First activity after deadline: ${formatUtcInTimezone(student.first_late_activity_at, timeZone)}`
  ].join("\n");
};

const StatusDot: React.FC<{ status: StudentGradingStatus }> = ({ status }) => (
  <span
    // A plain span may not carry a name of its own; an image may.
    role="img"
    className={styles.dot}
    style={{ color: statusColor[status] }}
    aria-label={statusLabel[status]}
    title={statusLabel[status]}
  >
    <Icon name={statusIcon[status]} size={14} />
  </span>
);

const Legend: React.FC<{ status: StudentGradingStatus; count: number }> = ({ status, count }) => {
  if (count === 0) return null;
  // The icon names the status only in a tooltip, so a screen reader gets the
  // status in words after the count.
  return (
    <span className={styles.legend} title={statusLabel[status]}>
      <span className={styles.legendIcon} style={{ color: statusColor[status] }}>
        <Icon name={statusIcon[status]} size={13} />
      </span>
      <span className="numeric">{count}</span>
      <VisuallyHidden> {statusLabel[status].toLowerCase()}</VisuallyHidden>
    </span>
  );
};

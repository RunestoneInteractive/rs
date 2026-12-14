import { DataGrid } from "@components/ui/DataGrid";
import { Icon } from "@components/ui/Icon";
import { SearchInput } from "@components/ui/SearchInput";
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Skeleton,
  Switch,
  Text,
  Tooltip,
  VisuallyHidden
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { ColumnDef, OnChangeFn, RowSelectionState, SortingState } from "@tanstack/react-table";
import classNames from "classnames";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { usePersistedPagination } from "@/hooks/usePersistedPagination";
import { useRouteHeadingFocus } from "@/hooks/useRouteHeadingFocus";
import { useSearchAnnouncement } from "@/hooks/useSearchAnnouncement";
import { Assignment } from "@/types/assignment";
import { formatUTCDateForDisplay } from "@/utils/date";

import { VisibilityValues } from "../edit/visibilityMode";

import styles from "./AssignmentList.module.css";
import { BulkActionsBar } from "./BulkActionsBar";
import { VisibilityDropdown } from "./VisibilityDropdown";

interface AssignmentListProps {
  assignments: Assignment[];
  loading?: boolean;
  globalFilter: string;
  setGlobalFilter: (value: string) => void;
  onCreateNew: () => void;
  onEdit: (assignment: Assignment) => void;
  onDuplicate: (assignment: Assignment) => void;
  onEnforceDueChange: (assignment: Assignment, enforce_due: boolean) => void;
  onImport: () => void;
  onVisibilityChange: (
    assignment: Assignment,
    data: { visible: boolean; visible_on: string | null; hidden_on: string | null }
  ) => void;
  onRemove: (assignment: Assignment) => void;
  onBulkVisibilityChange: (assignments: Assignment[], data: VisibilityValues) => void;
  onBulkEnforceDueChange: (assignments: Assignment[], enforce_due: boolean) => void;
  onBulkRemove: (assignments: Assignment[]) => void;
}

const SORT_STORAGE_KEY = "assignmentList_sortField";
const ORDER_STORAGE_KEY = "assignmentList_sortOrder";
const PAGINATION_STORAGE_PREFIX = "assignmentList";
const TABLE_MIN_WIDTH = 880;
const SKELETON_ROW_COUNT = 6;

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit"
};

/** Where focus goes once a deletion takes rows out of the table. */
interface FocusAfterRemoval {
  removedIds: number[];
  /**
   * Rows whose Delete button takes focus, in order of preference, or null for
   * the "Select all" checkbox.
   */
  nextRowIds: number[] | null;
}

const ListSkeleton = () => (
  <div className={styles.tableCard}>
    <div className={styles.skeletonRows} data-testid="assignment-list-skeleton">
      {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => (
        <div key={i} className={styles.skeletonRow}>
          <Skeleton height={14} width="22%" />
          <Skeleton height={20} width={72} radius="xl" />
          <Skeleton height={14} width="14%" />
          <Skeleton height={14} width="14%" />
          <Skeleton height={14} width={40} />
          <Skeleton height={20} width={96} radius="xl" />
        </div>
      ))}
    </div>
  </div>
);

export const AssignmentList = ({
  assignments,
  loading = false,
  globalFilter,
  setGlobalFilter,
  onCreateNew,
  onEdit,
  onDuplicate,
  onEnforceDueChange,
  onImport,
  onRemove,
  onVisibilityChange,
  onBulkVisibilityChange,
  onBulkEnforceDueChange,
  onBulkRemove
}: AssignmentListProps) => {
  const headingRef = useRouteHeadingFocus(window.location.pathname);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [focusAfterRemoval, setFocusAfterRemoval] = useState<FocusAfterRemoval | null>(null);
  const tableCardRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const [sortField, setSortField] = useState<string>(
    () => localStorage.getItem(SORT_STORAGE_KEY) || "name"
  );
  const [sortDesc, setSortDesc] = useState<boolean>(() => {
    const stored = localStorage.getItem(ORDER_STORAGE_KEY);

    return stored ? Number(stored) === -1 : false;
  });

  const sorting: SortingState = useMemo(
    () => [{ id: sortField, desc: sortDesc }],
    [sortField, sortDesc]
  );

  const handleSortingChange: OnChangeFn<SortingState> = useCallback(
    (updater) => {
      const next = typeof updater === "function" ? updater(sorting) : updater;
      const first = next[0];

      if (!first) {
        return;
      }
      setSortField(first.id);
      setSortDesc(first.desc);
      localStorage.setItem(SORT_STORAGE_KEY, first.id);
      localStorage.setItem(ORDER_STORAGE_KEY, String(first.desc ? -1 : 1));
    },
    [sorting]
  );

  const filteredAssignments = useMemo(() => {
    const query = globalFilter.trim().toLowerCase();

    if (!query) {
      return assignments;
    }
    return assignments.filter((a) => a.name?.toLowerCase().includes(query));
  }, [assignments, globalFilter]);

  const [pagination, setPagination] = usePersistedPagination(PAGINATION_STORAGE_PREFIX, {
    rowCount: filteredAssignments.length
  });

  const selectedAssignments = useMemo(
    () => filteredAssignments.filter((assignment) => rowSelection[String(assignment.id)]),
    [filteredAssignments, rowSelection]
  );

  const clearSelection = useCallback(() => setRowSelection({}), []);

  useEffect(() => {
    clearSelection();
  }, [globalFilter, clearSelection]);

  // Clearing the selection removes the bulk actions bar, and with it the
  // focused button, so focus goes to the checkbox that starts a selection.
  const handleClearSelection = useCallback(() => {
    selectAllRef.current?.focus();
    clearSelection();
  }, [clearSelection]);

  // Bulk changes keep the selection, so the bar and the button that made the
  // change stay put, ready for another change to the same assignments.
  const handleBulkVisibilityApply = useCallback(
    (values: VisibilityValues) => {
      onBulkVisibilityChange(selectedAssignments, values);
    },
    [onBulkVisibilityChange, selectedAssignments]
  );

  const handleBulkEnforceDueApply = useCallback(
    (enforceDue: boolean) => {
      onBulkEnforceDueChange(selectedAssignments, enforceDue);
    },
    [onBulkEnforceDueChange, selectedAssignments]
  );

  const handleBulkDelete = useCallback(() => {
    setFocusAfterRemoval({
      removedIds: selectedAssignments.map((assignment) => assignment.id),
      nextRowIds: null
    });
    onBulkRemove(selectedAssignments);
    clearSelection();
  }, [onBulkRemove, selectedAssignments, clearSelection]);

  const confirmRemove = useCallback(
    (rowData: Assignment) => {
      modals.openConfirmModal({
        title: "Delete assignment",
        children: (
          <Text size="sm">Delete &quot;{rowData.name}&quot;? This can&apos;t be undone.</Text>
        ),
        labels: { confirm: "Delete", cancel: "Cancel" },
        confirmProps: { color: "red" },
        onConfirm: () => {
          const rowIds = Array.from(
            tableCardRef.current?.querySelectorAll<HTMLElement>("[data-delete-assignment]") ?? [],
            (button) => Number(button.dataset.deleteAssignment)
          );
          const index = rowIds.indexOf(rowData.id);

          setFocusAfterRemoval({
            removedIds: [rowData.id],
            nextRowIds:
              index < 0
                ? []
                : [rowIds[index + 1], rowIds[index - 1]].filter((id) => id !== undefined)
          });
          onRemove(rowData);
        }
      });
    },
    [onRemove]
  );

  // A bulk delete removes the bulk actions bar at once, taking focus with it.
  useEffect(() => {
    if (focusAfterRemoval?.nextRowIds === null) {
      selectAllRef.current?.focus();
    }
  }, [focusAfterRemoval]);

  // Once the deleted rows leave the table, move focus from the button that
  // went with them: to a neighboring row's Delete button after one deletion,
  // to "Select all" after a bulk one, or to the heading when neither is left.
  useEffect(() => {
    if (
      !focusAfterRemoval ||
      assignments.some((assignment) => focusAfterRemoval.removedIds.includes(assignment.id))
    ) {
      return;
    }

    const { nextRowIds } = focusAfterRemoval;
    const target =
      nextRowIds === null
        ? selectAllRef.current
        : nextRowIds
            .map((id) =>
              tableCardRef.current?.querySelector<HTMLElement>(`[data-delete-assignment="${id}"]`)
            )
            .find(Boolean);

    setFocusAfterRemoval(null);
    (target ?? headingRef.current)?.focus();
  }, [assignments, focusAfterRemoval, headingRef]);

  const selectColumn = useMemo<ColumnDef<Assignment, unknown>>(
    () => ({
      id: "select",
      enableSorting: false,
      meta: {
        headerStyle: { width: 40 },
        align: "center",
        hiddenHeaderLabel: "Select assignments"
      },
      header: ({ table }) => (
        <Checkbox
          ref={selectAllRef}
          size="sm"
          aria-label="Select all assignments"
          checked={table.getIsAllRowsSelected()}
          indeterminate={table.getIsSomeRowsSelected() && !table.getIsAllRowsSelected()}
          onChange={table.getToggleAllRowsSelectedHandler()}
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          size="sm"
          aria-label={`Select ${row.original.name}`}
          checked={row.getIsSelected()}
          onChange={row.getToggleSelectedHandler()}
        />
      )
    }),
    []
  );

  // TanStack renders each `cell` function as a component, so a new column
  // definition remounts every cell, focused button and all. The data columns
  // therefore change only when a handler does, not when a row comes or goes.
  const dataColumns = useMemo<ColumnDef<Assignment, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        meta: { cellClassName: styles.clickableCell, onCellClick: onEdit },
        cell: ({ row }) => (
          <button
            type="button"
            className={styles.nameButton}
            onClick={(e) => {
              e.stopPropagation();
              onEdit(row.original);
            }}
            title="Click to edit assignment"
          >
            {row.original.name}
          </button>
        )
      },
      {
        accessorKey: "kind",
        header: "Type",
        meta: { cellClassName: styles.clickableCell, onCellClick: onEdit },
        cell: ({ row }) => (
          <span
            className={classNames(
              styles.typeTag,
              styles[row.original.kind?.toLowerCase() || "default"]
            )}
          >
            {row.original.kind || "Unknown"}
          </span>
        )
      },
      {
        accessorKey: "duedate",
        header: "Due date",
        meta: {
          cellClassName: classNames(styles.dateCell, styles.clickableCell),
          onCellClick: onEdit
        },
        cell: ({ row }) => formatUTCDateForDisplay(row.original.duedate, DATE_FORMAT)
      },
      {
        accessorKey: "updated_date",
        header: "Last updated",
        meta: {
          cellClassName: classNames(styles.dateCell, styles.clickableCell),
          onCellClick: onEdit
        },
        cell: ({ row }) =>
          row.original.updated_date
            ? formatUTCDateForDisplay(row.original.updated_date, DATE_FORMAT)
            : ""
      },
      {
        accessorKey: "enforce_due",
        header: "Late submissions",
        enableSorting: false,
        meta: { align: "center" },
        cell: ({ row }) => (
          <Group justify="center">
            <Tooltip
              label={
                !row.original.enforce_due
                  ? "Late submissions are allowed"
                  : "Late submissions are not allowed"
              }
              position="top"
            >
              <Switch
                size="sm"
                label={
                  <VisuallyHidden>Allow late submissions for {row.original.name}</VisuallyHidden>
                }
                checked={!row.original.enforce_due}
                onChange={(e) => onEnforceDueChange(row.original, !e.currentTarget.checked)}
              />
            </Tooltip>
          </Group>
        )
      },
      {
        accessorKey: "points",
        header: "Points",
        meta: { align: "right", cellClassName: "numeric" }
      },
      {
        id: "visible",
        header: "Visibility",
        enableSorting: false,
        cell: ({ row }) => (
          <VisibilityDropdown assignment={row.original} onChange={onVisibilityChange} />
        )
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        meta: { align: "center", hiddenHeaderLabel: "Actions" },
        cell: ({ row }) => (
          <div className={styles.rowActions}>
            <Tooltip label="Preview as student" position="top">
              <ActionIcon
                variant="subtle"
                color="gray"
                size={40}
                aria-label={`Preview as student: ${row.original.name} (opens in a new tab)`}
                onClick={() => {
                  const { protocol, hostname } = window.location;
                  const previewUrl = `${protocol}//${hostname}/assignment/student/doAssignment?assignment_id=${row.original.id}`;

                  window.open(previewUrl, "_blank");
                }}
              >
                <Icon name="eye" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Edit" position="top">
              <ActionIcon
                variant="subtle"
                color="gray"
                size={40}
                aria-label={`Edit ${row.original.name}`}
                onClick={() => onEdit(row.original)}
              >
                <Icon name="pencil" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Duplicate" position="top">
              <ActionIcon
                variant="subtle"
                color="gray"
                size={40}
                aria-label={`Duplicate ${row.original.name}`}
                onClick={() => onDuplicate(row.original)}
              >
                <Icon name="copy" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Delete" position="top">
              <ActionIcon
                variant="subtle"
                color="red"
                size={40}
                aria-label={`Delete ${row.original.name}`}
                data-delete-assignment={row.original.id}
                onClick={() => confirmRemove(row.original)}
              >
                <Icon name="trash" />
              </ActionIcon>
            </Tooltip>
          </div>
        )
      }
    ],
    [confirmRemove, onDuplicate, onEdit, onEnforceDueChange, onVisibilityChange]
  );

  const showSelectColumn = filteredAssignments.length > 1;
  const columns = useMemo(
    () => (showSelectColumn ? [selectColumn, ...dataColumns] : dataColumns),
    [showSelectColumn, selectColumn, dataColumns]
  );

  const selectedCount = selectedAssignments.length;
  const searchStatus = useSearchAnnouncement(
    !loading && globalFilter.trim()
      ? `${filteredAssignments.length} of ${assignments.length} assignments shown.`
      : "",
    globalFilter
  );
  const selectionStatus =
    selectedCount > 0
      ? `${selectedCount} ${selectedCount === 1 ? "assignment" : "assignments"} selected. Bulk actions are above the table.`
      : "";

  const showEmptyState = !loading && assignments.length === 0;

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div className={styles.titleGroup}>
          <h1 ref={headingRef} className={styles.pageTitle} tabIndex={-1}>
            Assignments
          </h1>
          {!loading && <span className={styles.countBadge}>{assignments.length}</span>}
        </div>
        <div className={styles.headerActions}>
          <SearchInput
            value={globalFilter}
            onChange={setGlobalFilter}
            placeholder="Search assignments"
            className={styles.search}
          />
          <Button variant="default" leftSection={<Icon name="download" />} onClick={onImport}>
            Import
          </Button>
          <Button
            className={styles.primaryCta}
            leftSection={<Icon name="plus" />}
            onClick={onCreateNew}
          >
            New assignment
          </Button>
        </div>
      </div>
      {/* Mounted throughout, so screen readers announce each change. */}
      <VisuallyHidden role="status" aria-atomic="true">
        {searchStatus}
      </VisuallyHidden>
      <VisuallyHidden role="status" aria-atomic="true">
        {selectionStatus}
      </VisuallyHidden>
      {loading ? (
        <ListSkeleton />
      ) : showEmptyState ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon}>
            <Icon name="clipboard-list" size={28} />
          </div>
          <h2 className={styles.emptyTitle}>Create your first assignment</h2>
          <p className={styles.emptyText}>
            Assignments you create will show up here. Start with readings, exercises, or a quiz.
          </p>
          <Button
            className={styles.primaryCta}
            leftSection={<Icon name="plus" />}
            onClick={onCreateNew}
          >
            New assignment
          </Button>
        </div>
      ) : (
        <>
          {selectedAssignments.length > 0 && (
            <BulkActionsBar
              selectedCount={selectedAssignments.length}
              onVisibilityApply={handleBulkVisibilityApply}
              onEnforceDueApply={handleBulkEnforceDueApply}
              onDelete={handleBulkDelete}
              onClear={handleClearSelection}
            />
          )}
          <div ref={tableCardRef} className={styles.tableCard}>
            <DataGrid
              data={filteredAssignments}
              columns={columns}
              getRowId={(row) => String(row.id)}
              sorting={sorting}
              onSortingChange={handleSortingChange}
              pagination={pagination}
              onPaginationChange={setPagination}
              enableRowSelection
              rowSelection={rowSelection}
              onRowSelectionChange={setRowSelection}
              emptyMessage="No assignments match your search"
              ariaLabel="Assignments"
              minWidth={TABLE_MIN_WIDTH}
              enableSortingRemoval={false}
            />
          </div>
        </>
      )}
    </div>
  );
};

import {
  Announcements,
  closestCenter,
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  UniqueIdentifier,
  useSensor,
  useSensors
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Checkbox, Menu, Table, VisuallyHidden } from "@mantine/core";
import classNames from "classnames";
import { ReactNode, Ref, RefCallback, useEffect, useMemo, useRef } from "react";

import { DraggingExerciseColumns } from "@/types/components/editableTableCell";

import { announce } from "../Announcer";
import { Icon } from "../Icon";

import styles from "./EditableDataTable.module.css";

export interface EditableColumn<T> {
  key: string;
  header: ReactNode;
  hiddenHeaderLabel?: string;
  width?: number | string;
  field?: DraggingExerciseColumns;
  align?: "left" | "center" | "right";
  flushCell?: boolean;
  render: (row: T) => ReactNode;
}

interface RowEntity {
  id: number;
}

interface EditableDataTableProps<T extends RowEntity> {
  data: T[];
  columns: EditableColumn<T>[];
  selection: T[];
  onSelectionChange: (rows: T[]) => void;
  onReorder: (orderedIds: number[]) => void;
  emptyMessage: ReactNode;
  ariaLabel?: string;
  containerRef?: (element: HTMLDivElement | null) => void;
  scrollSentinelRef?: RefCallback<HTMLElement>;
  flush?: boolean;
  children?: ReactNode;
  getRowLabel?: (row: T) => string;
  /** The "Select all rows" checkbox, for moving focus to it. */
  selectAllRef?: Ref<HTMLInputElement>;
}

interface EditableRowProps<T extends RowEntity> {
  row: T;
  index: number;
  rowCount: number;
  columns: EditableColumn<T>[];
  selected: boolean;
  onToggle: (row: T) => void;
  onMove: (row: T, toIndex: number) => void;
  rowLabel: string;
}

const SETTLE_DURATION_MS = 200;

// Space picks a row up to drag it with the arrow keys. Enter is left to click
// the handle, which opens its menu of moves, as a click or tap does.
const KEYBOARD_CODES = { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] };

const SCREEN_READER_INSTRUCTIONS = {
  draggable:
    "Press Enter for ways to move this row. Or press Space to pick it up, the arrow keys to move it, and Space again to drop it, or Escape to cancel."
};

const EditableRow = <T extends RowEntity>({
  row,
  index,
  rowCount,
  columns,
  selected,
  onToggle,
  onMove,
  rowLabel
}: EditableRowProps<T>) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.id,
    transition: { duration: SETTLE_DURATION_MS, easing: "var(--rs-spring-snappy)" }
  });

  const baseTransform = CSS.Transform.toString(transform);
  // The handle opens a menu, so it says so rather than calling itself sortable.
  const handleAttributes = { ...attributes, "aria-roledescription": undefined };
  const isFirst = index === 0;
  const isLast = index === rowCount - 1;

  return (
    <Table.Tr
      ref={setNodeRef}
      data-item-id={row.id}
      data-selected={selected || undefined}
      data-dragging={isDragging || undefined}
      style={{
        transform: isDragging && baseTransform ? `${baseTransform} scale(0.98)` : baseTransform,
        transition,
        zIndex: isDragging ? 1 : undefined,
        position: isDragging ? "relative" : undefined
      }}
    >
      <Table.Td className={styles.controlCell}>
        <Checkbox
          size="sm"
          checked={selected}
          onChange={() => onToggle(row)}
          label={<VisuallyHidden>{`Select ${rowLabel}`}</VisuallyHidden>}
        />
      </Table.Td>
      {columns.map((col) => (
        <Table.Td
          key={col.key}
          data-field={col.field}
          data-flush-cell={col.flushCell || undefined}
          className={col.flushCell ? styles.flushTd : undefined}
          style={{ width: col.width, textAlign: col.align ?? "left" }}
        >
          {col.render(row)}
        </Table.Td>
      ))}
      <Table.Td className={styles.controlCell}>
        {/* Dragging needs a steady pointer, so a click or tap opens moves too.
            Opening puts focus on the first move that applies, rather than on
            a placeholder, so a screen reader names a move at once. Mantine
            would otherwise take a disabled item, so it is marked here. */}
        <Menu position="bottom-end" returnFocus withInitialFocusPlaceholder={false}>
          <Menu.Target>
            <button
              type="button"
              className={styles.dragHandle}
              aria-label={`Reorder ${rowLabel}`}
              data-reorder-handle={row.id}
              {...handleAttributes}
              {...listeners}
            >
              <Icon name="bars" size={16} />
            </button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<Icon name="arrow-up" size={16} />}
              disabled={isFirst}
              data-autofocus={!isFirst || undefined}
              onClick={() => onMove(row, index - 1)}
            >
              Move up
            </Menu.Item>
            <Menu.Item
              leftSection={<Icon name="arrow-down" size={16} />}
              disabled={isLast}
              data-autofocus={(isFirst && !isLast) || undefined}
              onClick={() => onMove(row, index + 1)}
            >
              Move down
            </Menu.Item>
            <Menu.Item
              leftSection={<Icon name="arrow-bar-to-up" size={16} />}
              disabled={isFirst}
              onClick={() => onMove(row, 0)}
            >
              Move to top
            </Menu.Item>
            <Menu.Item
              leftSection={<Icon name="arrow-bar-to-down" size={16} />}
              disabled={isLast}
              onClick={() => onMove(row, rowCount - 1)}
            >
              Move to bottom
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Table.Td>
    </Table.Tr>
  );
};

export const EditableDataTable = <T extends RowEntity>({
  data,
  columns,
  selection,
  onSelectionChange,
  onReorder,
  emptyMessage,
  ariaLabel,
  containerRef,
  scrollSentinelRef,
  flush = false,
  children,
  getRowLabel,
  selectAllRef
}: EditableDataTableProps<T>) => {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: KEYBOARD_CODES
    })
  );
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const setWrapRef = (element: HTMLDivElement | null) => {
    wrapRef.current = element;
    containerRef?.(element);
  };

  const selectedIds = useMemo(() => new Set(selection.map((row) => row.id)), [selection]);
  const allSelected = data.length > 0 && data.every((row) => selectedIds.has(row.id));
  const someSelected = data.some((row) => selectedIds.has(row.id));

  const toggleRow = (row: T) => {
    if (selectedIds.has(row.id)) {
      onSelectionChange(selection.filter((item) => item.id !== row.id));
    } else {
      onSelectionChange([...selection, row]);
    }
  };

  const toggleAll = () => {
    onSelectionChange(allSelected ? [] : [...data]);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      return;
    }
    const fromIndex = data.findIndex((row) => row.id === active.id);
    const toIndex = data.findIndex((row) => row.id === over.id);

    if (fromIndex === -1 || toIndex === -1) {
      return;
    }
    onReorder(arrayMove(data, fromIndex, toIndex).map((row) => row.id));
  };

  // A move from a handle's menu shows once the rows come back in the new
  // order. Moving the row's element can drop focus to the page, so focus goes
  // back to the row's handle, and the move is announced.
  const pendingMoveRef = useRef<{ id: number; toIndex: number } | null>(null);

  const moveRow = (row: T, toIndex: number) => {
    const fromIndex = data.findIndex((item) => item.id === row.id);

    if (fromIndex === -1 || fromIndex === toIndex) {
      return;
    }
    pendingMoveRef.current = { id: row.id, toIndex };
    onReorder(arrayMove(data, fromIndex, toIndex).map((item) => item.id));
  };

  useEffect(() => {
    const pending = pendingMoveRef.current;
    const movedRow = pending && data[pending.toIndex];

    if (!pending || !movedRow || movedRow.id !== pending.id) {
      return;
    }
    pendingMoveRef.current = null;
    if (!document.activeElement || document.activeElement === document.body) {
      wrapRef.current?.querySelector<HTMLElement>(`[data-reorder-handle="${pending.id}"]`)?.focus();
    }
    announce(
      `${getRowLabel?.(movedRow) ?? `row ${movedRow.id}`} moved to position ${pending.toIndex + 1} of ${data.length}.`
    );
  }, [data, getRowLabel]);

  const rowIds = useMemo(() => data.map((row) => row.id), [data]);
  const columnCount = columns.length + 2;

  const rowLabelOf = (row: T) => getRowLabel?.(row) ?? `row ${row.id}`;

  // dnd-kit's own announcements name rows by their ids ("Draggable item 660
  // was dropped over droppable area 659"), so say which row moved and where.
  const labelOf = (id: UniqueIdentifier) => {
    const row = data.find((item) => item.id === id);

    return row ? rowLabelOf(row) : `row ${id}`;
  };
  const positionOf = (id: UniqueIdentifier) =>
    `position ${data.findIndex((item) => item.id === id) + 1} of ${data.length}`;
  // Picking a row up also reports it as over its own place, which would
  // replace "Picked up"; only a change of place is announced.
  const lastOverIdRef = useRef<UniqueIdentifier | null>(null);
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      lastOverIdRef.current = active.id;
      return `Picked up ${labelOf(active.id)}, ${positionOf(active.id)}.`;
    },
    onDragOver: ({ active, over }) => {
      if (!over || over.id === lastOverIdRef.current) {
        return undefined;
      }
      lastOverIdRef.current = over.id;
      return `${labelOf(active.id)} moved to ${positionOf(over.id)}.`;
    },
    onDragEnd: ({ active, over }) =>
      over
        ? `Dropped ${labelOf(active.id)} at ${positionOf(over.id)}.`
        : `Dropped ${labelOf(active.id)}. It stays at ${positionOf(active.id)}.`,
    onDragCancel: ({ active }) =>
      `Move cancelled. ${labelOf(active.id)} stays at ${positionOf(active.id)}.`
  };

  return (
    <div
      className={classNames(styles.wrap, { [styles.wrapFlush]: flush })}
      data-flush={flush || undefined}
      ref={setWrapRef}
    >
      {scrollSentinelRef && (
        <div ref={scrollSentinelRef} className={styles.scrollSentinel} data-scroll-sentinel="" />
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis]}
        onDragEnd={handleDragEnd}
        accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
      >
        <Table stickyHeader verticalSpacing="xs">
          {ariaLabel && (
            <Table.Caption>
              <VisuallyHidden>{ariaLabel}</VisuallyHidden>
            </Table.Caption>
          )}
          <Table.Thead>
            <Table.Tr>
              <Table.Th className={styles.controlCell}>
                <Checkbox
                  ref={selectAllRef}
                  size="sm"
                  checked={allSelected}
                  indeterminate={someSelected && !allSelected}
                  onChange={toggleAll}
                  label={<VisuallyHidden>Select all rows</VisuallyHidden>}
                />
                <VisuallyHidden>Select rows</VisuallyHidden>
              </Table.Th>
              {columns.map((col) => (
                <Table.Th
                  key={col.key}
                  style={{ width: col.width, textAlign: col.align ?? "left" }}
                >
                  {col.header}
                  {col.hiddenHeaderLabel && (
                    <VisuallyHidden>{col.hiddenHeaderLabel}</VisuallyHidden>
                  )}
                </Table.Th>
              ))}
              <Table.Th className={styles.controlCell}>
                <VisuallyHidden>Reorder</VisuallyHidden>
              </Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {data.length === 0 ? (
              <Table.Tr>
                <Table.Td colSpan={columnCount} role="status">
                  {emptyMessage}
                </Table.Td>
              </Table.Tr>
            ) : (
              <SortableContext items={rowIds} strategy={verticalListSortingStrategy}>
                {data.map((row, index) => (
                  <EditableRow
                    key={row.id}
                    row={row}
                    index={index}
                    rowCount={data.length}
                    columns={columns}
                    selected={selectedIds.has(row.id)}
                    onToggle={toggleRow}
                    onMove={moveRow}
                    rowLabel={rowLabelOf(row)}
                  />
                ))}
              </SortableContext>
            )}
          </Table.Tbody>
        </Table>
      </DndContext>
      {children}
    </div>
  );
};

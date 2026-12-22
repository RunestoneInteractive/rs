import { useScrollShadow } from "@components/shell/useScrollShadow";
import { useFocusAfterRemoval } from "@components/ui/EditableTable/useFocusAfterRemoval";

import { DraggingExerciseColumns } from "@/types/components/editableTableCell";
import { Exercise } from "@/types/exercises";

import { AssignmentReadingsTable } from "./AssignmentReadingsTable";
import styles from "./ReadingsListView.module.css";
import { ReadingsToolbar } from "./ReadingsToolbar";
import { MouseUpHandler } from "./types";

interface ReadingsListViewProps {
  globalFilter: string;
  setGlobalFilter: (filter: string) => void;
  selectedReadings: Exercise[];
  setSelectedReadings: (readings: Exercise[]) => void;
  /** Resolves to whether the readings were removed. */
  handleRemoveSelected: () => Promise<boolean>;
  assignmentReadings: Exercise[];
  startItemId: number | null;
  draggingFieldName: DraggingExerciseColumns | null;
  handleMouseDown: (itemId: number, fieldName: DraggingExerciseColumns) => void;
  handleMouseUp: MouseUpHandler;
  handleChange: (
    itemId: number,
    fieldName: DraggingExerciseColumns,
    value: string | number
  ) => void;
}

export const ReadingsListView = ({
  globalFilter,
  setGlobalFilter,
  selectedReadings,
  setSelectedReadings,
  handleRemoveSelected,
  assignmentReadings,
  startItemId,
  draggingFieldName,
  handleMouseDown,
  handleMouseUp,
  handleChange
}: ReadingsListViewProps) => {
  const { sentinelRef, scrolled } = useScrollShadow();
  const { selectAllRef, headingRef, focusAfterRemoving } = useFocusAfterRemoval(assignmentReadings);

  const removeSelected = async () => {
    focusAfterRemoving(
      selectedReadings.map((x) => x.id).filter((id): id is number => id !== undefined)
    );
    if (!(await handleRemoveSelected())) {
      focusAfterRemoving(null);
    }
  };

  return (
    <section className={styles.card} aria-label="Sections to read">
      <ReadingsToolbar
        globalFilter={globalFilter}
        setGlobalFilter={setGlobalFilter}
        totalCount={assignmentReadings.length}
        selectedReadings={selectedReadings}
        handleRemoveSelected={removeSelected}
        scrolled={scrolled}
        headingRef={headingRef}
      />
      <AssignmentReadingsTable
        assignmentReadings={assignmentReadings}
        selectedReadings={selectedReadings}
        setSelectedReadings={setSelectedReadings}
        globalFilter={globalFilter}
        startItemId={startItemId}
        draggingFieldName={draggingFieldName}
        handleMouseDown={handleMouseDown}
        handleMouseUp={handleMouseUp}
        handleChange={handleChange}
        scrollSentinelRef={sentinelRef}
        selectAllRef={selectAllRef}
      />
    </section>
  );
};

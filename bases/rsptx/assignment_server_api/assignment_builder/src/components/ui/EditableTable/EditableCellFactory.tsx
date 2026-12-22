import { EditableTableDropdownCell } from "@components/ui/EditableTable/EditableTableDropdownCell";
import { EditableTableInputNumberCell } from "@components/ui/EditableTable/EditableTableInputCell";
import { withCellRangeSelector } from "@components/ui/EditableTable/hoc/WithCellRangeSelector";
import { FC, memo } from "react";

import {
  DraggingExerciseDropdownColumns,
  DraggingExerciseNumberColumns,
  EditableCellFactoryProps,
  EditableCellProps,
  isDropdownField,
  isNumberField
} from "@/types/components/editableTableCell";

// Built once, outside any render: a component made during render is a new
// type each time, so React would remount the cell, and drop its focus,
// whenever the cell's value changed.
const RangeSelectableCell = withCellRangeSelector((props: EditableCellProps) => {
  if (isDropdownField(props.fieldName)) {
    return (
      <EditableTableDropdownCell
        {...props}
        fieldName={props.fieldName as DraggingExerciseDropdownColumns}
        value={props.value as string}
      />
    );
  }

  if (isNumberField(props.fieldName)) {
    return (
      <EditableTableInputNumberCell
        {...props}
        fieldName={props.fieldName as DraggingExerciseNumberColumns}
        value={props.value as number}
      />
    );
  }

  return <div>No config for this type of field</div>;
});

export const EditableCellFactory: FC<EditableCellFactoryProps> = memo(
  ({
    fieldName,
    itemId,
    handleMouseDown,
    handleChange,
    value,
    questionType,
    isDragging,
    rowLabel
  }) => {
    return (
      <RangeSelectableCell
        fieldName={fieldName}
        itemId={itemId}
        handleMouseDown={handleMouseDown}
        handleChange={handleChange}
        value={value}
        questionType={questionType}
        isDragging={isDragging}
        rowLabel={rowLabel}
      />
    );
  },
  (prevProps, nextProps) => {
    return (
      JSON.stringify(prevProps) === JSON.stringify(nextProps) &&
      prevProps.handleChange === nextProps.handleChange
    );
  }
);

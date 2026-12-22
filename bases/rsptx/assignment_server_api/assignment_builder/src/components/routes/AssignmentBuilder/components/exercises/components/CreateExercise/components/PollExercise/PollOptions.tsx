import { PollOption } from "@components/routes/AssignmentBuilder/components/exercises/components/CreateExercise/types/PollTypes";
import { Editor } from "@components/routes/AssignmentBuilder/components/exercises/components/TipTap/Editor";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  UniqueIdentifier
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ActionIcon, Tooltip, UnstyledButton } from "@mantine/core";
import { useCallback, useRef } from "react";

import { Icon } from "@/components/ui/Icon";
import { ReorderMenu } from "@/components/ui/sortable/ReorderMenu";
import {
  REORDER_KEYBOARD_CODES,
  reorderInstructions,
  useReorderMenuMove,
  useSortableAnnouncements
} from "@/components/ui/sortable/sortableAccessibility";

import { itemLabel } from "../../utils/itemLabel";
import { REMOVE_OPTION_CONFIRM, confirmRemoval } from "../../utils/removeConfirm";
import { isTipTapContentEmpty } from "../../utils/validation";

import styles from "./PollOptions.module.css";

interface PollOptionItemProps {
  option: PollOption;
  onUpdate: (id: string, updates: Partial<PollOption>) => void;
  onRemove: (id: string) => void;
}

const SortableOption = ({
  option,
  index,
  onUpdate,
  onRemove,
  onMove,
  totalOptions
}: PollOptionItemProps & {
  index: number;
  onMove: (toIndex: number) => void;
  totalOptions: number;
}) => {
  const number = index + 1;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: option.id,
    transition: { duration: 250, easing: "var(--rs-spring-snappy)" }
  });

  const baseTransform = CSS.Transform.toString(transform);
  const style = {
    transform: isDragging && baseTransform ? `${baseTransform} scale(0.98)` : baseTransform,
    transition,
    zIndex: isDragging ? 1 : undefined
  };

  const handleContentChange = useCallback(
    (html: string) => {
      onUpdate(option.id, { choice: html });
    },
    [option.id, onUpdate]
  );

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={styles.optionContainer}
      data-dragging={isDragging || undefined}
    >
      <ReorderMenu
        label={`Reorder option ${number}`}
        itemId={option.id}
        index={index}
        count={totalOptions}
        onMove={onMove}
        handleProps={{ ...attributes, ...listeners }}
        className={styles.dragHandle}
      >
        <Icon name="bars" />
      </ReorderMenu>
      <div className={styles.optionContent}>
        <Editor
          content={option.choice}
          onChange={handleContentChange}
          ariaLabel={`Option ${number}`}
        />
      </div>
      <div className={styles.optionActions}>
        <Tooltip label="Remove option" position="left">
          <ActionIcon
            variant="subtle"
            color="red"
            onClick={() => onRemove(option.id)}
            disabled={totalOptions <= 2}
            aria-label={`Remove option ${number}`}
          >
            <Icon name="trash" size={16} />
          </ActionIcon>
        </Tooltip>
      </div>
    </div>
  );
};

export const PollOptions = ({
  options,
  onChange
}: {
  options: PollOption[];
  onChange: (options: PollOption[]) => void;
}) => {
  const sensors = useSensors(
    // A press without a move is a click, which opens the handle's menu.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: REORDER_KEYBOARD_CODES
    })
  );
  const listRef = useRef<HTMLDivElement>(null);
  const optionIds = options.map((option) => option.id);
  const labelOf = (id: UniqueIdentifier) => {
    const index = optionIds.indexOf(String(id));

    return itemLabel("option", index, options[index]?.choice);
  };
  const announcements = useSortableAnnouncements(optionIds, labelOf);
  const moveWithMenu = useReorderMenuMove(optionIds, labelOf, listRef);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = options.findIndex((option) => option.id === active.id);
      const newIndex = options.findIndex((option) => option.id === over.id);

      onChange(arrayMove(options, oldIndex, newIndex));
    }
  };

  const handleUpdate = useCallback(
    (id: string, updates: Partial<PollOption>) => {
      onChange(options.map((option) => (option.id === id ? { ...option, ...updates } : option)));
    },
    [options, onChange]
  );

  const handleRemove = (id: string) => {
    if (options.length <= 2) return;
    const option = options.find((opt) => opt.id === id);

    confirmRemoval({
      hasContent: !!option && !isTipTapContentEmpty(option.choice || ""),
      ...REMOVE_OPTION_CONFIRM,
      onConfirm: () => onChange(options.filter((opt) => opt.id !== id))
    });
  };

  const handleAdd = () => {
    const newOption: PollOption = {
      id: `option-${crypto.randomUUID()}`,
      choice: ""
    };

    onChange([...options, newOption]);
  };

  return (
    <div className={styles.optionsContainer}>
      <div className={styles.optionsHeader}>
        <h3>Poll options</h3>
      </div>

      <div className={styles.optionsContent}>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
          accessibility={{ announcements, screenReaderInstructions: reorderInstructions("option") }}
        >
          <SortableContext items={optionIds} strategy={verticalListSortingStrategy}>
            <div className={styles.optionsList} ref={listRef}>
              {options.map((option, index) => (
                <div key={option.id} data-option-id={option.id}>
                  <SortableOption
                    option={option}
                    index={index}
                    onUpdate={handleUpdate}
                    onRemove={handleRemove}
                    onMove={(toIndex) =>
                      moveWithMenu(option.id, toIndex, (fromIndex) =>
                        onChange(arrayMove(options, fromIndex, toIndex))
                      )
                    }
                    totalOptions={options.length}
                  />
                </div>
              ))}
            </div>
          </SortableContext>
        </DndContext>

        <UnstyledButton className={styles.addRow} onClick={handleAdd} aria-label="Add option">
          <Icon name="plus" size={14} />
          Add option
        </UnstyledButton>
      </div>
    </div>
  );
};

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import React, { FC, useRef } from "react";

import { ParsonsBlock } from "@/utils/preview/parsonsPreview";

import { BlockItem } from "./BlockItem";

interface SortableBlockProps {
  id: string;
  block: ParsonsBlock;
  language: string;
  indentWidth: number;
  maxIndent: number;
  blockWidth: number;
  blockIndex?: number;
  onContentChange: (id: string, content: string) => void;
  onRemove: (id: string) => void;
  onAddAlternative?: (id: string) => void;
  onCorrectChange?: (id: string, isCorrect: boolean) => void;
  onSplitBlock?: (id: string, lineIndex: number) => void;
  onDistractorChange?: (id: string, isDistractor: boolean) => void;
  onPairedChange?: (id: string, paired: boolean) => void;
  onExplanationChange?: (id: string, explanation: string) => void;
  onTagChange?: (id: string, tag: string) => void;
  onDependsChange?: (id: string, depends: string[]) => void;
  onOrderChange?: (id: string, order: number) => void;
  hasAlternatives?: boolean;
  showAddAlternative?: boolean;
  showDragHandle?: boolean;
  isFirstInLine?: boolean;
  grader?: "line" | "dag";
  orderMode?: "random" | "custom";
  allTags?: string[];
  mode?: "simple" | "enhanced";
  "data-tour"?: string;
  reorder?: { index: number; count: number; onMove: (toIndex: number) => void };
}

export const SortableBlock: FC<SortableBlockProps> = ({
  id,
  block,
  language,
  indentWidth,
  maxIndent,
  blockWidth,
  blockIndex,
  onContentChange,
  onRemove,
  onAddAlternative,
  onCorrectChange,
  onSplitBlock,
  onDistractorChange,
  onPairedChange,
  onExplanationChange,
  onTagChange,
  onDependsChange,
  onOrderChange,
  hasAlternatives,
  showAddAlternative = true,
  showDragHandle = true,
  isFirstInLine = false,
  grader = "line",
  orderMode = "random",
  allTags = [],
  mode = "enhanced",
  "data-tour": dataTour,
  reorder
}) => {
  const handleRef = useRef<HTMLDivElement>(null);

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,

    transition: { duration: 250, easing: "var(--rs-spring-snappy)" },

    data: {
      type: "parsons-block",
      block,
      groupId: block.groupId
    },

    attributes: {
      role: "button",
      tabIndex: 0
    }
  });

  const baseTransform = CSS.Transform.toString(transform);
  const style = {
    marginLeft: !isDragging && !hasAlternatives ? `${block.indent * indentWidth}px` : 0,
    transform: isDragging && baseTransform ? `${baseTransform} scale(0.98)` : baseTransform,
    transition,
    zIndex: isDragging ? 1 : 0,
    flex: hasAlternatives ? `0 0 ${blockWidth}%` : 1,
    width: `${blockWidth}%`,
    minWidth: hasAlternatives ? "200px" : undefined,
    maxWidth: hasAlternatives ? undefined : "800px"
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="sortable-block"
      data-dragging={isDragging || undefined}
      data-indent={block.indent}
      data-group-id={block.groupId || ""}
      data-id={id}
      data-tour={dataTour}
    >
      <BlockItem
        block={block}
        language={language}
        isDragging={isDragging}
        indentWidth={indentWidth}
        maxIndent={maxIndent}
        blockWidth={100}
        blockIndex={blockIndex}
        onContentChange={onContentChange}
        onRemove={onRemove}
        onAddAlternative={onAddAlternative}
        onCorrectChange={onCorrectChange}
        onSplitBlock={onSplitBlock}
        onDistractorChange={onDistractorChange}
        onPairedChange={onPairedChange}
        onExplanationChange={onExplanationChange}
        onTagChange={onTagChange}
        onDependsChange={onDependsChange}
        onOrderChange={onOrderChange}
        showCorrectCheckbox={Boolean(block.groupId)}
        hasAlternatives={hasAlternatives}
        showAddAlternative={showAddAlternative}
        showDragHandle={showDragHandle}
        isFirstInLine={isFirstInLine}
        grader={grader}
        orderMode={orderMode}
        allTags={allTags}
        mode={mode}
        dragHandleProps={showDragHandle ? { ref: handleRef, attributes, listeners } : undefined}
        reorder={reorder}
      />
    </div>
  );
};

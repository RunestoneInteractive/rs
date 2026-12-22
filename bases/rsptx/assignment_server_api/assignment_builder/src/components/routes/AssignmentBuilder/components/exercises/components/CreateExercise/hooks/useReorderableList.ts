import { UniqueIdentifier } from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { useRef } from "react";

import {
  reorderInstructions,
  useReorderMenuMove,
  useSortableAnnouncements
} from "@/components/ui/sortable/sortableAccessibility";

import { itemLabel } from "../utils/itemLabel";

/**
 * What an editor's sortable list needs for its items to be moved without a
 * drag and for dnd-kit to name them: `accessibility` for its DndContext, a
 * `containerRef` around the items, and `move` for each handle's menu.
 */
export const useReorderableList = <T>(
  items: T[],
  getId: (item: T) => string,
  getHtml: (item: T) => string | undefined,
  noun: string,
  onReorder: (next: T[]) => void
) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const ids = items.map(getId);
  const labelOf = (id: UniqueIdentifier) => {
    const index = ids.indexOf(String(id));

    return itemLabel(noun, index, index === -1 ? undefined : getHtml(items[index]));
  };
  const announcements = useSortableAnnouncements(ids, labelOf);
  const moveWithMenu = useReorderMenuMove(ids, labelOf, containerRef);

  return {
    containerRef,
    ids,
    move: (id: string, toIndex: number) =>
      moveWithMenu(id, toIndex, (fromIndex) => onReorder(arrayMove(items, fromIndex, toIndex))),
    accessibility: { announcements, screenReaderInstructions: reorderInstructions(noun) }
  };
};

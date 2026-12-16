import { Announcements, UniqueIdentifier } from "@dnd-kit/core";
import { RefObject, useEffect, useRef } from "react";

import { announce } from "../Announcer";

/**
 * Space picks an item up to drag it with the arrow keys. Enter is left to
 * click the handle, which opens its menu of moves, as a click or tap does.
 */
export const REORDER_KEYBOARD_CODES = {
  start: ["Space"],
  cancel: ["Escape"],
  end: ["Space", "Enter"]
};

/** What a screen reader says on reaching a handle, for items called `noun`. */
export const reorderInstructions = (noun: string) => ({
  draggable: `Press Enter for ways to move this ${noun}. Or press Space to pick it up, the arrow keys to move it, and Space again to drop it, or Escape to cancel.`
});

/**
 * dnd-kit's own announcements name items by their ids ("Draggable item
 * option-3f2a was dropped over droppable area option-9c1d"), so these say
 * which item moved and where.
 */
export const useSortableAnnouncements = (
  ids: UniqueIdentifier[],
  labelOf: (id: UniqueIdentifier) => string
): Announcements => {
  // Picking an item up also reports it as over its own place, which would
  // replace "Picked up"; only a change of place is announced.
  const lastOverIdRef = useRef<UniqueIdentifier | null>(null);
  const positionOf = (id: UniqueIdentifier) => `position ${ids.indexOf(id) + 1} of ${ids.length}`;

  return {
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
};

/**
 * A move from a handle's menu shows once the items come back in the new
 * order. Moving the item's element can drop focus to the page, so focus goes
 * back to its handle, and the move is announced. `move` takes the item, where
 * it goes, and a function that applies the new order.
 */
export const useReorderMenuMove = (
  ids: UniqueIdentifier[],
  labelOf: (id: UniqueIdentifier) => string,
  containerRef: RefObject<HTMLElement>
) => {
  const pendingMoveRef = useRef<{ id: UniqueIdentifier; toIndex: number } | null>(null);
  const order = ids.join("\u0000");

  useEffect(() => {
    const pending = pendingMoveRef.current;

    if (!pending || ids[pending.toIndex] !== pending.id) {
      return;
    }
    pendingMoveRef.current = null;
    if (!document.activeElement || document.activeElement === document.body) {
      containerRef.current
        ?.querySelector<HTMLElement>(`[data-reorder-handle="${CSS.escape(String(pending.id))}"]`)
        ?.focus();
    }
    announce(`${labelOf(pending.id)} moved to position ${pending.toIndex + 1} of ${ids.length}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the order changes
  }, [order]);

  return (id: UniqueIdentifier, toIndex: number, apply: (fromIndex: number) => void) => {
    const fromIndex = ids.indexOf(id);

    if (fromIndex === -1 || fromIndex === toIndex) {
      return;
    }
    pendingMoveRef.current = { id, toIndex };
    apply(fromIndex);
  };
};

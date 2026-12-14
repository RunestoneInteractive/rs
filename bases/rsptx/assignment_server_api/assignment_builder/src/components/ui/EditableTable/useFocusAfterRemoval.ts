import { useEffect, useRef } from "react";

/**
 * Moves focus once removed rows have left a table. The Remove button that had
 * focus is disabled by then, so focus would otherwise fall to the page. It
 * goes to "Select all rows" while rows remain, and to the table's heading,
 * which needs tabIndex -1, once the table is empty.
 */
export const useFocusAfterRemoval = (rows: { id?: number }[]) => {
  const selectAllRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const removedIdsRef = useRef<number[] | null>(null);

  useEffect(() => {
    const removedIds = removedIdsRef.current;

    if (!removedIds || rows.some((row) => row.id !== undefined && removedIds.includes(row.id))) {
      return;
    }
    removedIdsRef.current = null;
    (rows.length ? selectAllRef.current : headingRef.current)?.focus();
  }, [rows]);

  /** Call with the ids being removed, then with null if the removal fails. */
  const focusAfterRemoving = (ids: number[] | null) => {
    removedIdsRef.current = ids;
  };

  return { selectAllRef, headingRef, focusAfterRemoving };
};

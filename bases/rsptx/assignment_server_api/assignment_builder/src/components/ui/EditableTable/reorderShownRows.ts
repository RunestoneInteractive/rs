/**
 * The full order once the rows shown, such as a search's results, are put in
 * a new order. Each shown row takes the place of one that was shown, so the
 * rows that aren't shown keep their places. The server numbers the ids it is
 * sent from 0, so sending only the shown rows would scramble the rest.
 */
export const reorderShownRows = (allIds: number[], reorderedShownIds: number[]): number[] => {
  const shown = new Set(reorderedShownIds);
  let next = 0;

  return allIds.map((id) => (shown.has(id) ? reorderedShownIds[next++] : id));
};

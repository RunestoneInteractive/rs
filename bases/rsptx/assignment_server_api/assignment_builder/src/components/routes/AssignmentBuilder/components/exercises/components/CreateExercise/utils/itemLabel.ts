/**
 * Names a list item for a screen reader: by its number and, when it has some,
 * the start of its text, such as `option 2, "Paris"`.
 */
export const itemLabel = (noun: string, index: number, html?: string): string => {
  const text = (html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!text) {
    return `${noun} ${index + 1}`;
  }
  return `${noun} ${index + 1}, “${text.length > 40 ? `${text.slice(0, 40)}…` : text}”`;
};

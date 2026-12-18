// Questions saved before the TipTap math extension switched to `\( \)` delimiters (#1155,
// 372901bb, Feb 2026) store inline math as
//   <span data-type="inlineMath" data-latex="x^2" ...>$x^2$</span>
// Now that `$` no longer starts math in the previews (#1517), MathJax would show that literal
// `$x^2$`. This rewrites only the span's text from its `data-latex` attribute, in memory, so the
// stored htmlsrc is left untouched.
const INLINE_MATH_SELECTOR = 'span[data-type="inlineMath"][data-latex]';
const INLINE_MATH_MARKER = /data-type\s*=\s*["']?inlineMath/;

export function normalizeLegacyInlineMath(html: string): string {
  if (!html || !INLINE_MATH_MARKER.test(html)) {
    return html;
  }

  const template = document.createElement("template");

  template.innerHTML = html;
  let changed = false;

  template.content.querySelectorAll<HTMLElement>(INLINE_MATH_SELECTOR).forEach((span) => {
    const latex = span.getAttribute("data-latex") ?? "";
    const text = span.textContent ?? "";

    // `$$ ... $$` is still a display delimiter, and `\( ... \)` content is already current.
    if (span.getAttribute("data-display") === "yes" || !latex || !/^\$[^$]/.test(text)) {
      return;
    }
    span.textContent = `\\(${latex}\\)`;
    changed = true;
  });

  return changed ? template.innerHTML : html;
}

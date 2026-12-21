// ***********************************************************************
// |docname| - Lists of line numbers such as "1, 3-5"
// ***********************************************************************
// Shared by the ActiveCode editor and the code highlighter, which both read
// ``data-highlight-lines``. It imports nothing, so code outside editors can
// use it without loading the editor.
"use strict";

/**
 * Parse a ``data-highlight-lines`` value such as ``"1, 3-5"`` into line
 * numbers (here ``[1, 3, 4, 5]``).
 *
 * @param {string|number} spec
 * @returns {number[]}
 */
export function parseLineList(spec) {
    const lines = [];
    for (const part of String(spec ?? "").split(",")) {
        const [start, end] = part
            .trim()
            .split("-")
            .map((n) => parseInt(n));
        if (Number.isNaN(start)) continue;
        const last = Number.isNaN(end) || end === undefined ? start : end;
        for (let n = start; n <= last; n++) lines.push(n);
    }
    return lines;
}

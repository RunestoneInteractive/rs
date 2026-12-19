// ***********************************************************************
// |docname| - Highlight marked code, loading the highlighter only if needed
// ***********************************************************************
// Small enough to import anywhere: the highlighter and its languages load
// only when there is marked code to color. Components call
// ``highlightCodeUnder`` on their own container after building it, and
// ``webpack.index.js`` calls ``highlightMarkedCode`` for the whole page.
//
// Code opts in with ``data-syntax-highlight-language`` on its ``<code>``
// element; see ``codehighlight.js``.
"use strict";

/** Code the highlighter colors. */
export const CODE_SELECTOR = "code[data-syntax-highlight-language]";

/**
 * Color the marked code in ``root`` (an element or the document), loading
 * the highlighter only if there is some. Failures are logged, not thrown:
 * code that isn't colored is still readable.
 *
 * @returns {Promise<void>}
 */
export function highlightMarkedCode(root = document) {
    if (
        !root ||
        !(root.matches?.(CODE_SELECTOR) || root.querySelector(CODE_SELECTOR))
    ) {
        return Promise.resolve();
    }
    return import("./codehighlight.js")
        .then((highlighter) => highlighter.highlightAllUnder(root))
        .catch((error) => console.error("Error highlighting code:", error));
}

/**
 * As ``highlightMarkedCode``, for a component's container. Books built
 * before PreTeXt marked code for Runestone load Prism and mark code with
 * ``language-*`` classes instead, so Prism colors those, as it used to.
 *
 * @returns {Promise<void>}
 */
export function highlightCodeUnder(root) {
    const done = highlightMarkedCode(root);
    if (root && typeof Prism !== "undefined") {
        Prism.highlightAllUnder(root);
    }
    return done;
}

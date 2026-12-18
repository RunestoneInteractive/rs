// ***********************************************************************
// |docname| - Syntax highlighting for code outside the ActiveCode editor
// ***********************************************************************
// Colors program listings and inline code with the ActiveCode editor's
// grammars and colors, without loading the editor. The markup it reads:
//
// - ``<code data-syntax-highlight-language="python">``: code to color, in a
//   language ``languages.js`` knows (others are left alone). Code that
//   already holds elements is left alone too, since coloring would replace
//   them.
// - On a ``<pre>`` around it, ``data-line-numbers="yes"`` numbers the lines
//   and ``data-highlight-lines="2, 6-8"`` highlights lines, as for an
//   ActiveCode. Highlighted lines are ``<mark>`` elements, so screen readers
//   can report them.
//
// Each token gets a class for the light colors and one for the dark, and an
// injected style sheet picks between them by the page's mode, as the editor
// does (``dark-mode`` on ``<html>`` from PreTeXt, ``data-theme="dark"`` from
// Runestone). Dark code gets the editor's dark background, because VS
// Code's dark colors are tuned for it; light code keeps the page's
// background. ``setColorScheme("light")`` keeps every page light and paints
// the light background, for pages such as slides that have no dark mode of
// their own.
//
// Line numbers are generated content, so copying the code doesn't copy them.
"use strict";

import { highlightCode, tagHighlighter } from "@lezer/highlight";
import { lineFills, vscodeDark, vscodeLight } from "./colors.js";
import { CODE_SELECTOR } from "./highlight_code_under.js";
import { loadCodeLanguage } from "./languages.js";
import { parseLineList } from "./line_list.js";
import { runMode } from "./run_mode.js";

function tokenHighlighter(styles, mode) {
    return tagHighlighter(
        styles.map((style, i) => ({
            tag: style.tag,
            class: `rs-code-${mode}-${i}`,
        })),
    );
}

const lightHighlighter = tokenHighlighter(vscodeLight.styles, "light");
const darkHighlighter = tokenHighlighter(vscodeDark.styles, "dark");
const highlighters = {
    page: [lightHighlighter, darkHighlighter],
    light: [lightHighlighter],
};

let colorScheme = "page";

/**
 * Follow the page's light or dark mode (``"page"``, the default), or keep
 * code light whatever the page does (``"light"``).
 */
export function setColorScheme(scheme) {
    colorScheme = scheme === "light" ? "light" : "page";
    const sheet = document.querySelector("style[data-runestone-code]");
    if (sheet) sheet.textContent = stylesheet(colorScheme);
}

/**
 * Highlight ``text``, reporting it the way ``@lezer/highlight``'s
 * ``highlightCode`` does.
 *
 * @param {{parser: object}|{mode: object}} language - from
 *     ``loadCodeLanguage``
 */
export function highlightText(language, text, using, putText, putBreak) {
    if (language.parser) {
        highlightCode(
            text,
            language.parser.parse(text),
            using,
            putText,
            putBreak,
        );
    } else {
        runMode(language.mode, text, using, putText, putBreak);
    }
}

// Style sheet
// ===========
const lightPage = ':root:not(.dark-mode):not([data-theme="dark"])';
const darkPages = [":root.dark-mode", ':root[data-theme="dark"]'];

function under(scopes, selector) {
    return scopes.map((scope) => `${scope} ${selector}`.trim()).join(", ");
}

function declarations(style) {
    return Object.entries(style)
        .filter(([property]) => property !== "tag")
        .map(
            ([property, value]) =>
                `${property.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}: ${value}`,
        )
        .join("; ");
}

// The rules for one mode's colors, under ``scopes``.
function modeRules(mode, theme, fills, scopes, paintBackground) {
    const rules = theme.styles.map(
        (style, i) =>
            `${under(scopes, `.rs-code-${mode}-${i}`)} { ${declarations(style)} }`,
    );
    rules.push(
        `${under(scopes, "code.rs-code")} { color: ${theme.settings.foreground} }`,
        `${under(scopes, "mark.rs-code-line")} { background-color: ${fills.highlighted} }`,
        `${under(scopes, ".rs-code-numbered .rs-code-line::before")} { color: ${theme.settings.gutterForeground} }`,
    );
    if (paintBackground) {
        rules.push(
            `${under(scopes, "pre.rs-code-block")}, ${under(scopes, ":not(pre) > code.rs-code")} { background-color: ${theme.settings.background} }`,
        );
    }
    return rules;
}

/** The style sheet for a color scheme (``"page"`` or ``"light"``). */
export function stylesheet(scheme = colorScheme) {
    const rules =
        scheme === "light"
            ? modeRules("light", vscodeLight, lineFills.light, [""], true)
            : [
                  ...modeRules(
                      "light",
                      vscodeLight,
                      lineFills.light,
                      [lightPage],
                      false,
                  ),
                  ...modeRules(
                      "dark",
                      vscodeDark,
                      lineFills.dark,
                      darkPages,
                      true,
                  ),
              ];
    rules.push(
        // Lines are blocks as wide as the longest, so a highlight spans the
        // whole scrolled width.
        "code.rs-code-lines { display: block; width: max-content; min-width: 100%; }",
        ".rs-code-line { display: block; }",
        "mark.rs-code-line { color: inherit; }",
        ".rs-code-numbered > code { counter-reset: rs-code-line; }",
        ".rs-code-numbered .rs-code-line { counter-increment: rs-code-line; }",
        // The "/ ''" alternative text keeps screen readers from reading the
        // numbers; browsers without it use the first declaration.
        ".rs-code-numbered .rs-code-line::before { " +
            "content: counter(rs-code-line); " +
            'content: counter(rs-code-line) / ""; ' +
            "display: inline-block; " +
            "width: calc(var(--rs-code-digits, 2) * 1ch); " +
            "margin-right: 1.5ch; text-align: right; user-select: none; }",
    );
    return rules.join("\n");
}

function mountStylesheet() {
    if (document.querySelector("style[data-runestone-code]")) return;
    const sheet = document.createElement("style");
    sheet.setAttribute("data-runestone-code", "");
    sheet.textContent = stylesheet(colorScheme);
    document.head.appendChild(sheet);
}

// Coloring
// ========

function appendPieces(parent, pieces) {
    for (const [text, classes] of pieces) {
        if (!text) continue;
        if (classes) {
            const span = document.createElement("span");
            span.className = classes;
            span.textContent = text;
            parent.appendChild(span);
        } else {
            parent.appendChild(document.createTextNode(text));
        }
    }
}

const isEmpty = (pieces) => pieces.every(([text]) => !text);

// Replace the code's text with its colored pieces. ``lines`` holds each
// line's [text, classes] pieces.
function render(code, lines, { numbered, highlighted }) {
    const fragment = document.createDocumentFragment();
    if (!numbered && !highlighted.size) {
        lines.forEach((pieces, i) => {
            if (i) fragment.appendChild(document.createTextNode("\n"));
            appendPieces(fragment, pieces);
        });
    } else {
        // A final line break ends the last line rather than starting one.
        const endsWithBreak = lines.length > 1 && isEmpty(lines.at(-1));
        const count = endsWithBreak ? lines.length - 1 : lines.length;
        for (let i = 0; i < count; i++) {
            const line = document.createElement(
                highlighted.has(i + 1) ? "mark" : "span",
            );
            line.className = "rs-code-line";
            appendPieces(line, lines[i]);
            // Inside the line, so the text and its copy keep every break.
            if (i < count - 1 || endsWithBreak) {
                line.appendChild(document.createTextNode("\n"));
            }
            fragment.appendChild(line);
        }
        code.classList.add("rs-code-lines");
        code.style.setProperty(
            "--rs-code-digits",
            String(String(count).length),
        );
    }
    code.replaceChildren(fragment);
}

function color(code, language) {
    if (code.classList.contains("rs-code") || code.childElementCount) return;
    const lines = [[]];
    highlightText(
        language,
        code.textContent,
        highlighters[colorScheme],
        (text, classes) => lines.at(-1).push([text, classes]),
        () => lines.push([]),
    );
    const pre =
        code.parentElement?.tagName === "PRE" ? code.parentElement : null;
    const numbered =
        !!pre?.hasAttribute("data-line-numbers") &&
        pre.getAttribute("data-line-numbers") !== "no";
    const highlighted = new Set(
        parseLineList(pre?.getAttribute("data-highlight-lines")),
    );
    render(code, lines, { numbered, highlighted });
    code.classList.add("rs-code");
    if (pre) {
        pre.classList.add("rs-code-block");
        if (numbered) pre.classList.add("rs-code-numbered");
    }
}

/**
 * Color one ``<code data-syntax-highlight-language>`` element.
 *
 * @returns {Promise<void>}
 */
export function highlightElement(code) {
    return highlightAllUnder(code);
}

/**
 * Color all the marked code in ``root`` (an element or the document),
 * ``root`` included. Each language loads once; code already colored is
 * skipped, so calling this again is harmless.
 *
 * @returns {Promise<void>}
 */
export async function highlightAllUnder(root = document) {
    const found = [...root.querySelectorAll(CODE_SELECTOR)];
    if (root.matches?.(CODE_SELECTOR)) found.unshift(root);
    const byLanguage = new Map();
    for (const code of found) {
        if (code.classList.contains("rs-code")) continue;
        const name = code.getAttribute("data-syntax-highlight-language");
        if (!byLanguage.has(name)) byLanguage.set(name, []);
        byLanguage.get(name).push(code);
    }
    if (!byLanguage.size) return;
    mountStylesheet();
    await Promise.all(
        [...byLanguage].map(async ([name, codes]) => {
            let language;
            try {
                language = await loadCodeLanguage(name);
            } catch (error) {
                console.warn(
                    `Code highlighting: could not load ${name}`,
                    error,
                );
                return;
            }
            if (!language) return;
            for (const code of codes) color(code, language);
        }),
    );
}

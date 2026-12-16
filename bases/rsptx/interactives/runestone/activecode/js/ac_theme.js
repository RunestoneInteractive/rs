// ***********************************************************************
// |docname| - Light and dark CodeMirror 6 themes for ActiveCode
// ***********************************************************************
// A theme is a pair of ordinary CodeMirror 6 theme extensions, one light and
// one dark, registered under a name. ``pageTheme()`` gives an editor the
// variant that matches the page and swaps it when the page changes mode.
//
// The page decides, never ``prefers-color-scheme``: PreTeXt resolves the
// reader's choice and the OS setting into the ``dark-mode`` class on
// ``<html>``, and Runestone's own pages set ``data-theme="dark"`` there.
// One MutationObserver per page watches both.
//
// Colors live here rather than in ``variables.less`` so that other
// CodeMirror themes can be dropped in later. Font and size are in
// ``editorLayout``, which every theme shares.
"use strict";

import { Compartment } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { createTheme } from "@uiw/codemirror-themes";
import {
    defaultSettingsVscodeDark,
    defaultSettingsVscodeLight,
    vscodeDarkStyle,
    vscodeLightStyle,
} from "@uiw/codemirror-theme-vscode";

export const DEFAULT_THEME = "vscode";

const themes = new Map();

/**
 * Make a theme available to ``pageTheme``.
 *
 * @param {string} name
 * @param {{light: import("@codemirror/state").Extension,
 *          dark: import("@codemirror/state").Extension}} pair - each is a
 *     CodeMirror theme (``EditorView.theme(..., {dark})``) plus its
 *     ``syntaxHighlighting``
 */
export function registerTheme(name, { light, dark }) {
    themes.set(name, { light, dark });
}

/** Whether PreTeXt or Runestone has put the page in dark mode. */
export function isDarkPage(root = document.documentElement) {
    return (
        root.classList.contains("dark-mode") ||
        root.getAttribute("data-theme") === "dark"
    );
}

/** The light or dark half of a registered theme (the default if unknown). */
export function themeFor(name, dark) {
    const pair = themes.get(name) ?? themes.get(DEFAULT_THEME);
    return dark ? pair.dark : pair.light;
}

// Called with the page's new mode whenever it changes.
const followers = new Set();
let observer = null;

function watchPage() {
    if (observer) return;
    observer = new MutationObserver(() => {
        const dark = isDarkPage();
        for (const follow of followers) follow(dark);
    });
    observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "data-theme"],
    });
}

/**
 * The ``name`` theme in the page's current mode, switching between its light
 * and dark halves when the page does.
 */
export function pageTheme(name = DEFAULT_THEME) {
    const compartment = new Compartment();
    const initiallyDark = isDarkPage();
    return [
        compartment.of(themeFor(name, initiallyDark)),
        ViewPlugin.define((view) => {
            let dark = initiallyDark;
            const follow = (pageDark) => {
                if (pageDark === dark) return;
                dark = pageDark;
                view.dispatch({
                    effects: compartment.reconfigure(themeFor(name, dark)),
                });
            };
            watchPage();
            followers.add(follow);
            // The page may have changed between creating the state and the view.
            follow(isDarkPage());
            return { destroy: () => followers.delete(follow) };
        }),
    ];
}

/**
 * Font and size, the same under every theme. The font is PreTeXt's
 * ``--font-monospace`` where set. The size is always the page's: PreTeXt
 * sizes its other code at .93rem, but the CodeMirror 5 editor inherited
 * the page's size, and this keeps that.
 */
export const editorLayout = EditorView.theme({
    ".cm-scroller": {
        fontFamily:
            'var(--font-monospace, Menlo, Monaco, Consolas, "Courier New", monospace)',
        fontSize: "inherit",
    },
    ".ptx-runestone-container & .cm-scroller": {
        lineHeight: "1.2",
    },
});

// ---------------------------------------------------------------------------
// The default "vscode" theme: VS Code's Light+ and Dark+ colors, as packaged
// by @uiw/codemirror-theme-vscode, with two changes:
//
// - The package's font is dropped; it would override ``editorLayout`` and
//   PreTeXt's monospace font.
// - Colors under 4.5:1 (WCAG AA) on the background or the locked and
//   highlighted line fills in ac_regions.js are darkened (light) or
//   lightened (dark) just enough to pass, keeping their hue.
//   ac_theme.test.js rechecks every color.
//
// The editor has no active-line highlight, so the theme's ``lineHighlight``
// is never drawn.
export const vscodeLightFixes = {
    "#267f99": "#247891", // types, classes, self
    "#098658": "#097f53", // numbers
    "#4078f2": "#2665f0", // links
    "#e45649": "#d52f20", // invalid
};
export const vscodeDarkFixes = {
    "#569cd6": "#5a9ed7", // keywords, True/False/None
    "#6a9955": "#75a65f", // comments
    "#d16969": "#d88080", // regular expressions
    "#ff0000": "#ff6666", // invalid
    "#808080": "#9a9a9a", // HTML angle brackets
    "#838383": "#878787", // gutter
};

function recolor(styles, fixes) {
    return styles.map((style) =>
        style.color in fixes ? { ...style, color: fixes[style.color] } : style,
    );
}

function vscodeTheme(theme, settings, styles, fixes) {
    return createTheme({
        theme,
        settings: {
            ...settings,
            fontFamily: undefined,
            gutterForeground:
                fixes[settings.gutterForeground] ?? settings.gutterForeground,
        },
        styles: recolor(styles, fixes),
    });
}

registerTheme("vscode", {
    light: vscodeTheme(
        "light",
        defaultSettingsVscodeLight,
        vscodeLightStyle,
        vscodeLightFixes,
    ),
    dark: vscodeTheme(
        "dark",
        defaultSettingsVscodeDark,
        vscodeDarkStyle,
        vscodeDarkFixes,
    ),
});

// ---------------------------------------------------------------------------
// The "runestone" theme: the colors ActiveCode had under CodeMirror 5. Not
// the default; kept in case we want to revert to match old colors.
const runestoneLight = [
    EditorView.theme({
        "&": { color: "#000000", backgroundColor: "#ffffff" },
        ".cm-content": { caretColor: "#000000" },
        ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#000000" },
        ".cm-selectionBackground": { backgroundColor: "#d9d9d9" },
        "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground":
            { backgroundColor: "#d7d4f0" },
        ".cm-gutters": {
            backgroundColor: "#f7f7f7",
            color: "#6b6b6b",
            borderRight: "1px solid #dddddd",
        },
        ".cm-activeLine": { backgroundColor: "rgba(0, 111, 255, 0.04)" },
        ".cm-activeLineGutter": {
            backgroundColor: "rgba(0, 111, 255, 0.04)",
        },
        // CodeMirror 5's #0b0 was 2.6:1 on white.
        ".cm-matchingBracket": {
            color: "#007a00",
            backgroundColor: "transparent",
        },
        ".cm-nonmatchingBracket": {
            color: "#aa2222",
            backgroundColor: "transparent",
        },
    }),
    syntaxHighlighting(
        HighlightStyle.define([
            {
                tag: [t.keyword, t.modifier],
                // #0679B7 was 4.47:1 on the locked-line fill
                color: "#05699e",
            },
            { tag: [t.atom, t.bool, t.null], color: "#221199" },
            { tag: t.number, color: "#116644" },
            {
                tag: [t.definition(t.variableName), t.definition(t.className)],
                color: "#0000ff",
            },
            { tag: t.variableName, color: "#5e1ca0" },
            { tag: t.special(t.variableName), color: "#0055aa" },
            { tag: t.standard(t.variableName), color: "#3300aa" },
            // CodeMirror 5's #085 was 4.2:1 on the active line
            { tag: t.typeName, color: "#007a4d" },
            { tag: t.comment, color: "#3a812e" },
            // CodeMirror 5's string-2 orange (#f50) was 3.2:1
            { tag: [t.string, t.special(t.string)], color: "#aa1111" },
            { tag: t.meta, color: "#555555" },
            { tag: t.tagName, color: "#117700" },
            { tag: t.attributeName, color: "#0000cc" },
            { tag: t.heading, color: "#0000ff", fontWeight: "bold" },
            { tag: t.link, color: "#0000cc", textDecoration: "underline" },
            { tag: t.invalid, color: "#d40000" }, // #f00 was 4:1
            { tag: t.strong, fontWeight: "bold" },
            { tag: t.emphasis, fontStyle: "italic" },
            { tag: t.strikethrough, textDecoration: "line-through" },
        ]),
    ),
];

// Dark is CodeMirror 5's "blackboard" with the contrast fixes ActiveCode
// already had.
const runestoneDark = [
    EditorView.theme(
        {
            "&": { color: "#f8f8f8", backgroundColor: "#141414" },
            ".cm-content": { caretColor: "#a7a7a7" },
            ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#a7a7a7" },
            ".cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground":
                { backgroundColor: "#364f95" },
            ".cm-gutters": {
                backgroundColor: "#0c1021",
                // #888 measured 4.22:1 against the gutter fills
                color: "#8f8f8f",
                border: "none",
            },
            ".cm-activeLine": {
                backgroundColor: "rgba(255, 255, 255, 0.04)",
            },
            ".cm-activeLineGutter": {
                backgroundColor: "rgba(255, 255, 255, 0.04)",
            },
            ".cm-matchingBracket": {
                color: "#ffffff",
                outline: "1px solid grey",
                backgroundColor: "transparent",
            },
            ".cm-nonmatchingBracket": {
                color: "#ff5353",
                backgroundColor: "transparent",
            },
        },
        { dark: true },
    ),
    syntaxHighlighting(
        HighlightStyle.define([
            {
                tag: [t.keyword, t.modifier, t.standard(t.variableName)],
                color: "#2d94fb",
            },
            { tag: [t.atom, t.bool, t.null, t.number], color: "#abc792" },
            {
                tag: [
                    t.definition(t.variableName),
                    t.definition(t.className),
                    t.tagName,
                    t.attributeName,
                ],
                color: "#8da6ce",
            },
            { tag: t.variableName, color: "#e3e1c2" },
            // CodeMirror 5's default #085 was 4.08:1 here
            { tag: t.typeName, color: "#2d94fb" },
            { tag: t.operator, color: "#f8f8f8" },
            { tag: t.comment, color: "#68a950" },
            { tag: [t.string, t.special(t.string)], color: "#ca9147" },
            { tag: t.meta, color: "#d8fa3c" },
            { tag: t.heading, color: "#cad18a", fontWeight: "bold" },
            { tag: t.link, color: "#8da6ce", textDecoration: "underline" },
            { tag: t.invalid, color: "#f8f8f8", backgroundColor: "#9d1e15" },
            { tag: t.strong, fontWeight: "bold" },
            { tag: t.emphasis, fontStyle: "italic" },
            { tag: t.strikethrough, textDecoration: "line-through" },
        ]),
    ),
];

registerTheme("runestone", { light: runestoneLight, dark: runestoneDark });

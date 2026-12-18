// ***********************************************************************
// |docname| - Code colors shared by the editor and highlighted code
// ***********************************************************************
// VS Code's Light+ and Dark+ colors, as packaged by
// ``@uiw/codemirror-theme-vscode`` 4.25 (MIT License), and the fills for
// locked and highlighted lines. ``ac_theme.js`` builds the ActiveCode
// editor's default theme from these tables and ``ac_regions.js`` its line
// fills; the code highlighter colors code outside editors with the same
// values, so the two always match.
//
// The tables are copied rather than imported because importing that
// package loads the whole CodeMirror editor: it builds an editor theme as
// soon as it is loaded. ``colors.test.js`` checks the copy against the
// package. Like everything in ``codehighlight/js/``, this module must not
// import the editor; ``editor_free.test.js`` enforces that.
"use strict";

import { tags as t } from "@lezer/highlight";

// The package's settings, without its font: that would override PreTeXt's
// monospace font.
export const vscodeLightSettings = {
    background: "#ffffff",
    foreground: "#383a42",
    caret: "#000",
    selection: "#add6ff",
    selectionMatch: "#a8ac94",
    lineHighlight: "#99999926",
    gutterBackground: "#fff",
    gutterForeground: "#237893",
    gutterActiveForeground: "#0b216f",
};

export const vscodeLightStyle = [
    {
        tag: [
            t.keyword,
            t.operatorKeyword,
            t.modifier,
            t.color,
            t.constant(t.name),
            t.standard(t.name),
            t.standard(t.tagName),
            t.special(t.brace),
            t.atom,
            t.bool,
            t.special(t.variableName),
        ],
        color: "#0000ff",
    },
    { tag: [t.moduleKeyword, t.controlKeyword], color: "#af00db" },
    {
        tag: [
            t.name,
            t.deleted,
            t.character,
            t.macroName,
            t.propertyName,
            t.variableName,
            t.labelName,
            t.definition(t.name),
        ],
        color: "#0070c1",
    },
    { tag: t.heading, fontWeight: "bold", color: "#0070c1" },
    {
        tag: [
            t.typeName,
            t.className,
            t.tagName,
            t.number,
            t.changed,
            t.annotation,
            t.self,
            t.namespace,
        ],
        color: "#267f99",
    },
    {
        tag: [t.function(t.variableName), t.function(t.propertyName)],
        color: "#795e26",
    },
    { tag: [t.number], color: "#098658" },
    {
        tag: [
            t.operator,
            t.punctuation,
            t.separator,
            t.url,
            t.escape,
            t.regexp,
        ],
        color: "#383a42",
    },
    { tag: [t.regexp], color: "#af00db" },
    {
        tag: [
            t.special(t.string),
            t.processingInstruction,
            t.string,
            t.inserted,
        ],
        color: "#a31515",
    },
    { tag: [t.angleBracket], color: "#383a42" },
    { tag: t.strong, fontWeight: "bold" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.strikethrough, textDecoration: "line-through" },
    { tag: [t.meta, t.comment], color: "#008000" },
    { tag: t.link, color: "#4078f2", textDecoration: "underline" },
    { tag: t.invalid, color: "#e45649" },
];

export const vscodeDarkSettings = {
    background: "#1e1e1e",
    foreground: "#9cdcfe",
    caret: "#c6c6c6",
    selection: "#6199ff2f",
    selectionMatch: "#72a1ff59",
    lineHighlight: "#ffffff0f",
    gutterBackground: "#1e1e1e",
    gutterForeground: "#838383",
    gutterActiveForeground: "#fff",
};

export const vscodeDarkStyle = [
    {
        tag: [
            t.keyword,
            t.operatorKeyword,
            t.modifier,
            t.color,
            t.constant(t.name),
            t.standard(t.name),
            t.standard(t.tagName),
            t.special(t.brace),
            t.atom,
            t.bool,
            t.special(t.variableName),
        ],
        color: "#569cd6",
    },
    { tag: [t.controlKeyword, t.moduleKeyword], color: "#c586c0" },
    {
        tag: [
            t.name,
            t.deleted,
            t.character,
            t.macroName,
            t.propertyName,
            t.variableName,
            t.labelName,
            t.definition(t.name),
        ],
        color: "#9cdcfe",
    },
    { tag: t.heading, fontWeight: "bold", color: "#9cdcfe" },
    {
        tag: [
            t.typeName,
            t.className,
            t.tagName,
            t.number,
            t.changed,
            t.annotation,
            t.self,
            t.namespace,
        ],
        color: "#4ec9b0",
    },
    {
        tag: [t.function(t.variableName), t.function(t.propertyName)],
        color: "#dcdcaa",
    },
    { tag: [t.number], color: "#b5cea8" },
    {
        tag: [
            t.operator,
            t.punctuation,
            t.separator,
            t.url,
            t.escape,
            t.regexp,
        ],
        color: "#d4d4d4",
    },
    { tag: [t.regexp], color: "#d16969" },
    {
        tag: [
            t.special(t.string),
            t.processingInstruction,
            t.string,
            t.inserted,
        ],
        color: "#ce9178",
    },
    { tag: [t.angleBracket], color: "#808080" },
    { tag: t.strong, fontWeight: "bold" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.strikethrough, textDecoration: "line-through" },
    { tag: [t.meta, t.comment], color: "#6a9955" },
    { tag: t.link, color: "#6a9955", textDecoration: "underline" },
    { tag: t.invalid, color: "#ff0000" },
];

// Colors under 4.5:1 (WCAG AA) on the background or the locked and
// highlighted line fills below are darkened (light) or lightened (dark)
// just enough to pass, keeping their hue. Light colors also pass on the
// light gray backgrounds PreTeXt gives code, since the highlighter keeps
// the page's background in light mode. ac_theme.test.js rechecks every
// color.
export const vscodeLightFixes = {
    "#267f99": "#247891", // types, classes, self
    "#098658": "#097f53", // numbers
    "#4078f2": "#2665f0", // links
    "#e45649": "#d02e1f", // invalid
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

function fixed(settings, styles, fixes) {
    return {
        settings: {
            ...settings,
            gutterForeground:
                fixes[settings.gutterForeground] ?? settings.gutterForeground,
        },
        styles: recolor(styles, fixes),
    };
}

/** The light VS Code colors, as the editor and the highlighter use them. */
export const vscodeLight = fixed(
    vscodeLightSettings,
    vscodeLightStyle,
    vscodeLightFixes,
);

/** The dark VS Code colors, as the editor and the highlighter use them. */
export const vscodeDark = fixed(
    vscodeDarkSettings,
    vscodeDarkStyle,
    vscodeDarkFixes,
);

// Fills for locked and highlighted lines, under any theme. Translucent, so
// the editor's selection (drawn behind the text) shows through.
export const lineFills = {
    light: {
        locked: "rgba(0, 0, 0, 0.03)",
        highlighted: "rgba(255, 255, 0, 0.1)",
    },
    dark: {
        locked: "rgba(255, 255, 255, 0.06)",
        highlighted: "rgba(255, 255, 43, 0.085)",
    },
};

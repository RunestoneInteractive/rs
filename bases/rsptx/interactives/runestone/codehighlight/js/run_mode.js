// ***********************************************************************
// |docname| - Run a CodeMirror 5 style stream parser outside an editor
// ***********************************************************************
// Languages that have no Lezer grammar come as stream parsers in CodeMirror
// 5's style: ``@codemirror/legacy-modes`` and ``gdscript_mode.js``. In the
// editor, ``StreamLanguage.define`` from ``@codemirror/language`` runs them,
// but that package loads the whole editor. ``runMode`` tokenizes text with
// such a parser on its own, and names each token's highlighting tags exactly
// as ``StreamLanguage`` does, so code outside editors is colored like code in
// them (``run_mode.test.js`` compares the two for every language).
//
// Like ``StreamLanguage`` when it parses without an editor, it starts the
// parser with an indent unit of 4 and reads lines with a tab size of 4 and an
// indent unit of 2.
"use strict";

import { tags } from "@lezer/highlight";
import { StringStream } from "@codemirror/streamparser";

// CodeMirror 5 style names that ``StreamLanguage`` translates. Any other
// token is read as highlighting tag names, such as ``"string.special"``.
const legacyNames = {
    variable: "variableName",
    "variable-2": "variableName.special",
    "string-2": "string.special",
    def: "variableName.definition",
    tag: "tagName",
    attribute: "attributeName",
    type: "typeName",
    builtin: "variableName.standard",
    qualifier: "modifier",
    error: "invalid",
    header: "heading",
    property: "propertyName",
};

// Lines longer than this are colored only up to here, as in the editor.
const maxLineLength = 10000;

// The tags for one token, as ``StreamLanguage``'s ``createTokenType`` reads
// them: space-separated names, each a tag followed by modifiers, such as
// ``"variableName.definition"``. ``extra`` is the parser's ``tokenTable``.
function tagsFor(token, extra) {
    const found = [];
    for (const name of token.split(" ")) {
        let current = [];
        for (const part of name.split(".")) {
            const value = extra[part] || tags[part];
            if (!value) continue;
            if (typeof value === "function") {
                if (current.length) current = current.map(value);
            } else if (!current.length) {
                current = Array.isArray(value) ? value : [value];
            }
        }
        found.push(...current);
    }
    return found;
}

// Each token string's class names, per parser and set of highlighters.
const classCache = new WeakMap();

function classesFor(token, parser, highlighters) {
    let cache = classCache.get(parser);
    if (!cache || cache.highlighters !== highlighters) {
        cache = { highlighters, byToken: new Map() };
        classCache.set(parser, cache);
    }
    if (cache.byToken.has(token)) return cache.byToken.get(token);
    const found = tagsFor(legacyNames[token] ?? token, parser.tokenTable || {});
    let classes = "";
    if (found.length) {
        for (const highlighter of highlighters) {
            const style = highlighter.style(found);
            if (style) classes = classes ? `${classes} ${style}` : style;
        }
    }
    cache.byToken.set(token, classes);
    return classes;
}

// As ``StreamLanguage``'s ``readToken``: a parser that doesn't advance gets
// ten tries.
function readToken(parser, stream, state) {
    stream.start = stream.pos;
    for (let i = 0; i < 10; i++) {
        const token = parser.token(stream, state);
        if (stream.pos > stream.start) return token;
    }
    throw new Error("Stream parser failed to advance stream.");
}

/**
 * Highlight ``text`` with a stream parser, reporting it the way
 * ``@lezer/highlight``'s ``highlightCode`` does.
 *
 * @param {object} parser - a stream parser: ``token``, and optionally
 *     ``startState``, ``blankLine`` and ``tokenTable``
 * @param {string} text
 * @param {readonly import("@lezer/highlight").Highlighter[]} highlighters
 * @param {function(string, string): void} putText - called with each piece
 *     of text and its class names ("" for none)
 * @param {function(): void} putBreak - called for each line break
 */
export function runMode(parser, text, highlighters, putText, putBreak) {
    const state = parser.startState ? parser.startState(4) : true;
    const lines = text.split("\n");
    lines.forEach((line, index) => {
        if (index > 0) putBreak();
        const stream = new StringStream(line, 4, 2);
        if (stream.eol()) {
            parser.blankLine?.(state, stream.indentUnit);
            return;
        }
        while (!stream.eol()) {
            if (stream.pos > maxLineLength) {
                putText(line.slice(stream.pos), "");
                break;
            }
            const token = readToken(parser, stream, state);
            const piece = line.slice(stream.start, stream.pos);
            putText(
                piece,
                token ? classesFor(token, parser, highlighters) : "",
            );
        }
    });
}

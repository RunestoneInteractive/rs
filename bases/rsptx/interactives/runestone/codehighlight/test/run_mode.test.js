// Tests for run_mode.js: a stream parser run outside the editor tags every
// character as StreamLanguage does inside it.
import { describe, it, expect } from "vitest";
import { StreamLanguage } from "@codemirror/language";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import { runMode } from "../js/run_mode.js";
import { loadCodeLanguage, codeLanguageNames } from "../js/languages.js";
import { samples } from "./samples.js";

// The class names of every character of ``text``, with "\n" for breaks.
function perCharacter(run) {
    const out = [];
    run(
        (text, classes) => {
            for (const ch of text) out.push(classes || "");
        },
        () => out.push("\n"),
    );
    return out;
}

const streamLanguages = new Map();
for (const name of codeLanguageNames()) {
    const language = await loadCodeLanguage(name);
    if (language.mode && !streamLanguages.has(language.mode)) {
        streamLanguages.set(language.mode, name);
    }
}

describe("runMode matches StreamLanguage", () => {
    for (const [mode, name] of streamLanguages) {
        it(`tags ${name} as the editor does`, () => {
            const text = samples[name];
            expect(text).toBeDefined();
            const ours = perCharacter((put, brk) =>
                runMode(mode, text, [classHighlighter], put, brk),
            );
            const language = StreamLanguage.define(mode);
            const editors = perCharacter((put, brk) =>
                highlightCode(
                    text,
                    language.parser.parse(text),
                    classHighlighter,
                    put,
                    brk,
                ),
            );
            expect(ours).toEqual(editors);
            // and the sample is colored at all, unless it is plain text
            expect(ours.some((c) => c && c !== "\n")).toBe(name !== "text");
        });
    }
});

describe("runMode", () => {
    const words = {
        startState: () => ({}),
        token(stream) {
            if (stream.match(/^\d+/)) return "number";
            if (stream.match(/^[a-z]+/)) return "variable-2";
            if (stream.match(/^@\w+/)) return "string.special";
            stream.next();
            return null;
        },
    };

    it("reports text and breaks as highlightCode does", () => {
        const pieces = [];
        runMode(
            words,
            "ab 12\n\n@x",
            [classHighlighter],
            (text, classes) => pieces.push([text, classes]),
            () => pieces.push("break"),
        );
        expect(pieces).toEqual([
            ["ab", "tok-variableName2"],
            [" ", ""],
            ["12", "tok-number"],
            "break",
            "break",
            ["@x", "tok-string2"],
        ]);
    });

    it("joins the classes of several highlighters", () => {
        const other = { style: (tags) => (tags.length ? "other" : null) };
        const pieces = [];
        runMode(
            words,
            "7",
            [classHighlighter, other],
            (text, classes) => pieces.push(classes),
            () => {},
        );
        expect(pieces).toEqual(["tok-number other"]);
    });

    it("refuses a parser that never advances", () => {
        const stuck = { token: () => null };
        expect(() =>
            runMode(
                stuck,
                "x",
                [],
                () => {},
                () => {},
            ),
        ).toThrow(/failed to advance/);
    });
});

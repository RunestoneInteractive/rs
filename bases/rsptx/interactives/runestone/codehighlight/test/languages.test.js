// Tests for languages.js: every language loads and colors its sample, and the
// Lezer grammars tag code exactly as the editor's languages do.
import { describe, it, expect } from "vitest";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import { pythonLanguage } from "@codemirror/lang-python";
import { javascriptLanguage } from "@codemirror/lang-javascript";
import { htmlLanguage } from "@codemirror/lang-html";
import { cssLanguage } from "@codemirror/lang-css";
import { javaLanguage } from "@codemirror/lang-java";
import { cppLanguage } from "@codemirror/lang-cpp";
import {
    codeLanguageNames,
    hasCodeLanguage,
    loadCodeLanguage,
} from "../js/languages.js";
import { runMode } from "../js/run_mode.js";
import { samples } from "./samples.js";

function perCharacter(parser, text) {
    const out = [];
    highlightCode(
        text,
        parser.parse(text),
        classHighlighter,
        (piece, classes) => {
            for (const ch of piece) out.push(classes || "");
        },
        () => out.push("\n"),
    );
    return out;
}

describe("loadCodeLanguage", () => {
    for (const name of codeLanguageNames()) {
        it(`loads ${name}`, async () => {
            const language = await loadCodeLanguage(name);
            expect(language.parser || language.mode).toBeTruthy();
            expect(hasCodeLanguage(name)).toBe(true);
        });
    }

    it("has a sample for every language, which gets colored", async () => {
        const names = new Set();
        for (const name of codeLanguageNames()) {
            names.add(await loadCodeLanguage(name));
        }
        for (const [name, text] of Object.entries(samples)) {
            const language = await loadCodeLanguage(name);
            expect(language, name).not.toBeNull();
            names.delete(language);
            const classes = [];
            const put = (piece, c) => classes.push(c);
            if (language.parser) {
                highlightCode(
                    text,
                    language.parser.parse(text),
                    classHighlighter,
                    put,
                    () => {},
                );
            } else {
                runMode(language.mode, text, [classHighlighter], put, () => {});
            }
            if (name === "text") {
                expect(classes.filter(Boolean), name).toEqual([]);
            } else {
                expect(classes.filter(Boolean).length, name).toBeGreaterThan(2);
            }
        }
        // every language object has a sample
        expect(names.size).toBe(0);
    });

    it("returns the same language for a name and its aliases", async () => {
        expect(await loadCodeLanguage("python3")).toBe(
            await loadCodeLanguage("python"),
        );
        expect(await loadCodeLanguage("c")).toBe(await loadCodeLanguage("cpp"));
        expect(await loadCodeLanguage("MATLAB")).toBe(
            await loadCodeLanguage("octave"),
        );
    });

    it("gives null for a language it doesn't know", async () => {
        expect(hasCodeLanguage("brainfudge")).toBe(false);
        expect(hasCodeLanguage("toString")).toBe(false);
        expect(await loadCodeLanguage("brainfudge")).toBeNull();
    });
});

describe("Lezer grammars match the editor's languages", () => {
    const editor = {
        python: pythonLanguage,
        javascript: javascriptLanguage,
        html: htmlLanguage,
        css: cssLanguage,
        java: javaLanguage,
        cpp: cppLanguage,
    };
    for (const [name, language] of Object.entries(editor)) {
        it(`tags ${name} as the editor does`, async () => {
            const { parser } = await loadCodeLanguage(name);
            expect(perCharacter(parser, samples[name])).toEqual(
                perCharacter(language.parser, samples[name]),
            );
        });
    }
});

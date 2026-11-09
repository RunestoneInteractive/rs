// ***********************************************************************
// |docname| - CodeMirror 6 language support for each ActiveCode language
// ***********************************************************************
// ``languageExtension(lang)`` turns an ActiveCode ``data-lang`` value into the
// CodeMirror extension that highlights, indents and comments it. To support a
// new language in the editor, add it to ``languages`` below.
import { StreamLanguage } from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { sql, SQLite } from "@codemirror/lang-sql";
import { java } from "@codemirror/lang-java";
import { cpp } from "@codemirror/lang-cpp";
import { kotlin } from "@codemirror/legacy-modes/mode/clike";
import { octave } from "@codemirror/legacy-modes/mode/octave";
import { gdscriptLanguage } from "./gdscript_language.js";

const kotlinLanguage = StreamLanguage.define(kotlin);
const octaveLanguage = StreamLanguage.define(octave);

// data-lang value -> function returning the language extension
const languages = new Map([
    ["python", python],
    ["python2", python],
    ["python3", python],
    ["javascript", javascript],
    ["html", html],
    ["htmlmixed", html],
    ["css", css],
    // SQL ActiveCodes run in sql.js, which is SQLite.
    ["sql", () => sql({ dialect: SQLite })],
    ["java", java],
    ["kotlin", () => kotlinLanguage],
    ["c", cpp],
    ["cpp", cpp],
    ["octave", () => octaveLanguage],
    ["MATLAB", () => octaveLanguage],
    ["gdscript", () => gdscriptLanguage],
]);

/**
 * The CodeMirror language extension for an ActiveCode language, or an empty
 * extension (plain text) for a language the editor doesn't know.
 *
 * @param {string} lang - the ActiveCode ``data-lang`` value
 * @returns {import("@codemirror/state").Extension}
 */
export function languageExtension(lang) {
    const make = languages.get(lang);
    return make ? make() : [];
}

// ***********************************************************************
// |docname| - CodeMirror 6 language support for each ActiveCode language
// ***********************************************************************
// ``languageExtension(lang)`` turns an ActiveCode ``data-lang`` value into the
// CodeMirror extension that highlights, indents and comments it. To support a
// new language in the editor, add it to ``languages`` below, and to
// ``codehighlight/js/languages.js`` for code outside editors.
//
// The extension also carries the language's completions, which the editor
// uses when a course sets autocomplete to "as you type". Python, JavaScript,
// HTML, CSS and SQL bring their own. The others get the words already in the
// code plus a keyword list.
import { StreamLanguage } from "@codemirror/language";
import { completeAnyWord } from "@codemirror/autocomplete";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { sql, SQLite } from "@codemirror/lang-sql";
import { java, javaLanguage } from "@codemirror/lang-java";
import { cpp, cppLanguage } from "@codemirror/lang-cpp";
import { kotlin } from "@codemirror/legacy-modes/mode/clike";
import { octave } from "@codemirror/legacy-modes/mode/octave";
import { gdscriptMode } from "../../codehighlight/js/gdscript_mode.js";

const kotlinLanguage = StreamLanguage.define(kotlin);
const octaveLanguage = StreamLanguage.define(octave);
const gdscriptLanguage = StreamLanguage.define(gdscriptMode);

const javaKeywords = (
    "abstract assert boolean break byte case catch char class continue " +
    "default do double else enum extends final finally float for if " +
    "implements import instanceof int interface long new package private " +
    "protected public record return short static super switch " +
    "synchronized this throw throws try var void volatile while true " +
    "false null String System Math Integer Double ArrayList HashMap"
).split(" ");

const cppKeywords = (
    "auto bool break case catch char class const constexpr continue " +
    "default delete do double else enum extern false float for if inline " +
    "int long namespace new nullptr private protected public return short " +
    "signed sizeof static struct switch template this throw true try " +
    "typedef typename union unsigned using virtual void volatile while " +
    "include define std cout cin endl string vector map printf scanf main"
).split(" ");

const octaveKeywords = (
    "function endfunction end if elseif else endif for endfor while " +
    "endwhile do until switch case otherwise endswitch try catch " +
    "end_try_catch break continue return true false pi disp printf " +
    "fprintf zeros ones length size numel sum mean max min abs sqrt"
).split(" ");

// Word completion, plus ``keywords`` if given, for a language whose package
// has no completion of its own. (Kotlin's and GDScript's keyword lists come
// with their modes.)
function withWords(language, keywords) {
    return [
        language.data.of({ autocomplete: completeAnyWord }),
        keywords ? language.data.of({ autocomplete: keywords }) : [],
    ];
}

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
    ["java", () => [java(), withWords(javaLanguage, javaKeywords)]],
    ["kotlin", () => [kotlinLanguage, withWords(kotlinLanguage)]],
    ["c", () => [cpp(), withWords(cppLanguage, cppKeywords)]],
    ["cpp", () => [cpp(), withWords(cppLanguage, cppKeywords)]],
    [
        "octave",
        () => [octaveLanguage, withWords(octaveLanguage, octaveKeywords)],
    ],
    [
        "MATLAB",
        () => [octaveLanguage, withWords(octaveLanguage, octaveKeywords)],
    ],
    ["gdscript", () => [gdscriptLanguage, withWords(gdscriptLanguage)]],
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

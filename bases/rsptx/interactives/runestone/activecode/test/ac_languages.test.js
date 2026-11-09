// Tests for the ActiveCode language map and the GDScript stream parser.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, language } from "@codemirror/language";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import { languageExtension } from "../js/ac_languages.js";
import { ACEditor } from "../js/ac_editor.js";

function stateFor(lang, doc = "") {
    return EditorState.create({ doc, extensions: languageExtension(lang) });
}

let warn;
beforeEach(() => {
    document.body.innerHTML = "";
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
    warn.mockRestore();
});

describe("languageExtension", () => {
    it.each([
        ["python", "python"],
        ["python2", "python"],
        ["python3", "python"],
        ["javascript", "javascript"],
        ["html", "html"],
        ["htmlmixed", "html"],
        ["css", "css"],
        ["sql", "sql"],
        ["java", "java"],
        ["kotlin", "kotlin"],
        ["c", "cpp"],
        ["cpp", "cpp"],
        ["octave", "octave"],
        ["MATLAB", "octave"],
        ["gdscript", "gdscript"],
    ])("gives %s the %s language", (lang, name) => {
        expect(stateFor(lang).facet(language)?.name).toBe(name);
    });

    it("falls back to plain text for an unknown language", () => {
        expect(stateFor("cobol").facet(language)).toBeNull();
        expect(stateFor("toString").facet(language)).toBeNull();
    });

    it.each([
        ["python", "#"],
        ["javascript", "//"],
        ["sql", "--"],
        ["java", "//"],
        ["kotlin", "//"],
        ["cpp", "//"],
        ["octave", "%"],
        ["gdscript", "#"],
    ])("knows the %s line comment, so Mod-/ works", (lang, token) => {
        const [comments] = stateFor(lang).languageDataAt("commentTokens", 0);
        expect(comments.line).toBe(token);
    });

    it.each([
        ["kotlin", 'fun main() { val s: String = "hi" // note\n}'],
        ["octave", "x = [1 2 3]; % note\ndisp(x)"],
        ["gdscript", "@export var speed: int = 5 # note"],
    ])("highlights %s with known tag names", (lang, code) => {
        const state = stateFor(lang, code);
        ensureSyntaxTree(state, state.doc.length, 5000);
        // StreamLanguage warns "Unknown highlighting tag" for a bad name.
        expect(warn).not.toHaveBeenCalled();
    });
});

describe("reformat", () => {
    it.each(["java", "cpp", "javascript"])(
        "indents the body of a block in %s",
        (lang) => {
            const parent = document.body.appendChild(
                document.createElement("div"),
            );
            const ed = new ACEditor(parent, {
                value: "void f() {\nreturn;\n}",
                language: languageExtension(lang),
            });
            ed.reformat();
            expect(ed.getValue()).toBe("void f() {\n    return;\n}");
        },
    );
});

describe("GDScript highlighting", () => {
    // Classes for the tags the GDScript parser should produce.
    const highlighter = tagHighlighter([
        { tag: tags.comment, class: "comment" },
        { tag: tags.special(tags.string), class: "stringname" },
        { tag: tags.string, class: "string" },
        { tag: tags.meta, class: "annotation" },
        { tag: tags.special(tags.variableName), class: "node" },
        { tag: tags.keyword, class: "keyword" },
        { tag: tags.atom, class: "constant" },
        { tag: tags.typeName, class: "type" },
        { tag: tags.number, class: "number" },
    ]);

    function tokens(code) {
        const state = stateFor("gdscript", code);
        const tree = ensureSyntaxTree(state, state.doc.length, 5000);
        const found = {};
        highlightTree(tree, highlighter, (from, to, cls) => {
            found[code.slice(from, to)] = cls;
        });
        return found;
    }

    it("classifies GDScript 4 syntax", () => {
        expect(
            tokens(
                "@export var speed: int = 5\n" +
                    "func _ready():\n" +
                    "    $Sprite.position = Vector2(PI, 0x1F)  # move\n" +
                    '    var n = &"name"\n' +
                    "    var ok = true\n",
            ),
        ).toEqual({
            "@export": "annotation",
            var: "keyword",
            int: "type",
            5: "number",
            func: "keyword",
            $Sprite: "node",
            Vector2: "type",
            PI: "constant",
            "0x1F": "number",
            "# move": "comment",
            '&"name"': "stringname",
            true: "constant",
        });
    });
});

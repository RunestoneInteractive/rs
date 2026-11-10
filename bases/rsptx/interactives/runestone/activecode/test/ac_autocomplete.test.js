// Tests for the editor's autocomplete modes, the values of the
// ``ac_autocomplete`` course attribute.
// No jquery-globals import: the editor must work without jQuery.
import { describe, it, expect, beforeEach } from "vitest";
import {
    acceptCompletion,
    completionStatus,
    currentCompletions,
    selectedCompletionIndex,
    startCompletion,
} from "@codemirror/autocomplete";
import { ACEditor } from "../js/ac_editor.js";
import { languageExtension } from "../js/ac_languages.js";

function makeEditor(value, options = {}) {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const ed = new ACEditor(parent, { value, ...options });
    ed.view.dispatch({ selection: { anchor: value.length } });
    return ed;
}

// Type at the end of the document, as a keystroke would.
function type(ed, text) {
    const end = ed.view.state.doc.length;
    ed.view.dispatch({
        changes: { from: end, insert: text },
        selection: { anchor: end + text.length },
        userEvent: "input.type",
    });
}

// Completion results are gathered after a short debounce.
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

const labels = (ed) => currentCompletions(ed.view.state).map((c) => c.label);

beforeEach(() => {
    document.body.innerHTML = "";
});

describe("on_request (the default)", () => {
    it("does not pop up while typing", async () => {
        const ed = makeEditor("counter = 1\n");
        type(ed, "cou");
        await settle();
        expect(completionStatus(ed.view.state)).toBe(null);
    });

    it("completes words from the code on Ctrl-Space", async () => {
        const ed = makeEditor("counter = 1\ncou");
        expect(startCompletion(ed.view)).toBe(true);
        await settle();
        expect(labels(ed)).toEqual(["counter"]);
    });

    it("is what an unknown mode gets", async () => {
        const ed = makeEditor("counter = 1\ncou", { autocomplete: "bogus" });
        type(ed, "n");
        await settle();
        expect(completionStatus(ed.view.state)).toBe(null);
        startCompletion(ed.view);
        await settle();
        expect(labels(ed)).toEqual(["counter"]);
    });

    it("leaves out the language's own suggestions", async () => {
        const ed = makeEditor("pri", { language: languageExtension("python") });
        startCompletion(ed.view);
        await settle();
        expect(labels(ed)).not.toContain("print");
    });
});

describe("off", () => {
    it("offers nothing, even on Ctrl-Space", async () => {
        const ed = makeEditor("counter = 1\ncou", { autocomplete: "off" });
        expect(startCompletion(ed.view)).toBe(false);
        type(ed, "n");
        await settle();
        expect(completionStatus(ed.view.state)).toBe(null);
    });
});

describe("as_you_type", () => {
    const asYouType = (value, lang) =>
        makeEditor(value, {
            autocomplete: "as_you_type",
            language: lang ? languageExtension(lang) : undefined,
        });

    it("suggests Python names while typing", async () => {
        const ed = asYouType("total = 0\n", "python");
        type(ed, "pr");
        await settle();
        expect(labels(ed)).toContain("print");
        type(ed, "\nto");
        await settle();
        expect(labels(ed)).toContain("total");
    });

    it("selects nothing, so Enter still starts a new line", async () => {
        const ed = asYouType("", "python");
        type(ed, "pr");
        await settle();
        expect(completionStatus(ed.view.state)).toBe("active");
        expect(selectedCompletionIndex(ed.view.state)).toBe(null);
        expect(acceptCompletion(ed.view)).toBe(false);
    });

    it("gives Java the words in the code and its keywords", async () => {
        const ed = asYouType("int total = 0;\n", "java");
        type(ed, "t");
        await settle();
        expect(labels(ed)).toEqual(
            expect.arrayContaining(["total", "throw", "true"]),
        );
    });

    it("gives GDScript its keywords", async () => {
        const ed = asYouType("", "gdscript");
        type(ed, "fu");
        await settle();
        expect(labels(ed)).toContain("func");
    });

    it("falls back to words in the code for an unknown language", async () => {
        const ed = asYouType("counter = 1\n");
        type(ed, "cou");
        await settle();
        expect(labels(ed)).toEqual(["counter"]);
    });
});

describe("setAutocomplete", () => {
    it("switches modes in place", async () => {
        const ed = makeEditor("counter = 1\n");
        ed.setAutocomplete("as_you_type");
        type(ed, "cou");
        await settle();
        expect(labels(ed)).toEqual(["counter"]);
        ed.setAutocomplete("off");
        expect(startCompletion(ed.view)).toBe(false);
    });
});

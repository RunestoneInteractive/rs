// Tests for ACEditor, the CodeMirror 6 wrapper used by ActiveCode.
// No jquery-globals import: the editor must work without jQuery.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { python } from "@codemirror/lang-python";
import { ACEditor } from "../js/ac_editor.js";

function makeEditor(options = {}) {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    return new ACEditor(parent, { value: "print('hi')", ...options });
}

function pressTab(target) {
    target.dispatchEvent(
        new KeyboardEvent("keydown", {
            key: "Tab",
            code: "Tab",
            keyCode: 9,
            bubbles: true,
            cancelable: true,
        }),
    );
}

function releaseTab() {
    document.dispatchEvent(
        new KeyboardEvent("keyup", { key: "Tab", code: "Tab", bubbles: true }),
    );
}

beforeEach(() => {
    document.body.innerHTML = "";
});

describe("CodeMirror 5 compatible API", () => {
    it("builds a CodeMirror 6 editor holding the initial text", () => {
        const ed = makeEditor({ value: "x = 1\nprint(x)" });
        expect(ed.getValue()).toBe("x = 1\nprint(x)");
        expect(ed.dom.classList.contains("cm-editor")).toBe(true);
        expect(ed.getWrapperElement()).toBe(ed.dom);
    });

    it("replaces the whole text with setValue", () => {
        const ed = makeEditor();
        ed.setValue("a\nb");
        expect(ed.getValue()).toBe("a\nb");
    });

    it("lets the user undo a setValue, as CodeMirror 5 did", () => {
        const ed = makeEditor({ value: "old" });
        ed.setValue("new");
        undo(ed.view);
        expect(ed.getValue()).toBe("old");
    });

    it("keeps acEditEvent as a plain flag for callers to set", () => {
        const ed = makeEditor();
        expect(ed.acEditEvent).toBe(false);
        ed.acEditEvent = true;
        expect(ed.acEditEvent).toBe(true);
    });

    it("accepts refresh() and setSize() from CodeMirror 5 callers", () => {
        const ed = makeEditor();
        ed.refresh();
        ed.setSize(500, "20em");
        expect(ed.dom.style.width).toBe("500px");
        expect(ed.dom.style.height).toBe("20em");
    });

    it('calls on("change") handlers for typing and for setValue', () => {
        const ed = makeEditor({ value: "a" });
        const seen = [];
        ed.on("change", (editor) => seen.push(editor.getValue()));
        ed.view.dispatch({ changes: { from: 1, insert: "b" } });
        ed.setValue("c");
        ed.view.dispatch({ selection: { anchor: 0 } });
        expect(seen).toEqual(["ab", "c"]);
    });

    it("ignores CodeMirror 5 events it does not have", () => {
        const ed = makeEditor();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const handler = vi.fn();
        ed.on("blur", handler);
        ed.setValue("x");
        expect(handler).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});

describe("edit reporting", () => {
    it("reports edits made by the user", () => {
        const onUserEdit = vi.fn();
        const ed = makeEditor({ onUserEdit });
        ed.view.dispatch({
            changes: { from: 0, insert: "x" },
            userEvent: "input.type",
        });
        expect(onUserEdit).toHaveBeenCalledTimes(1);
    });

    it("does not report setValue", () => {
        const onUserEdit = vi.fn();
        const ed = makeEditor({ onUserEdit });
        ed.setValue("replaced");
        expect(onUserEdit).not.toHaveBeenCalled();
    });

    it("reports an undo of setValue, since the user did that", () => {
        const onUserEdit = vi.fn();
        const ed = makeEditor({ onUserEdit });
        ed.setValue("replaced");
        undo(ed.view);
        expect(onUserEdit).toHaveBeenCalledTimes(1);
    });
});

describe("keyboard", () => {
    it("indents with Tab when focused by pointer", () => {
        const ed = makeEditor({ value: "x" });
        ed.view.contentDOM.dispatchEvent(new FocusEvent("focus"));
        pressTab(ed.view.contentDOM);
        releaseTab();
        expect(ed.getValue()).toBe("    x");
    });

    it("lets Tab leave an editor that Tab moved focus into", () => {
        const ed = makeEditor({ value: "x" });
        // Tab is down on the previous element when focus arrives.
        pressTab(document.body);
        ed.view.contentDOM.dispatchEvent(new FocusEvent("focus"));
        releaseTab();
        pressTab(ed.view.contentDOM);
        releaseTab();
        expect(ed.getValue()).toBe("x");
    });

    it("uses the configured indentation width", () => {
        const ed = makeEditor({ value: "x", indent: 2 });
        ed.view.contentDOM.dispatchEvent(new FocusEvent("focus"));
        pressTab(ed.view.contentDOM);
        releaseTab();
        expect(ed.getValue()).toBe("  x");
    });

    it("lets onKeydown claim a key before CodeMirror sees it", () => {
        const onKeydown = vi.fn(() => true);
        const ed = makeEditor({ value: "x", onKeydown });
        pressTab(ed.view.contentDOM);
        releaseTab();
        expect(onKeydown).toHaveBeenCalled();
        expect(ed.getValue()).toBe("x");
    });
});

describe("paste blocking", () => {
    it("refuses paste when blockPaste is set", () => {
        const ed = makeEditor({ blockPaste: true });
        const paste = new Event("paste", { bubbles: true, cancelable: true });
        ed.view.contentDOM.dispatchEvent(paste);
        expect(paste.defaultPrevented).toBe(true);
    });

    it("leaves paste alone by default", () => {
        const ed = makeEditor();
        const paste = new Event("paste", { bubbles: true, cancelable: true });
        // Stop CodeMirror's own paste handling, which needs clipboardData.
        ed.view.contentDOM.addEventListener("paste", (e) =>
            e.stopImmediatePropagation(),
        );
        ed.view.contentDOM.dispatchEvent(paste);
        expect(paste.defaultPrevented).toBe(false);
    });
});

describe("language features", () => {
    it("labels the editing area for assistive technology", () => {
        const ed = makeEditor({ label: "ActiveCode Editor" });
        expect(ed.view.contentDOM.getAttribute("aria-label")).toBe(
            "ActiveCode Editor",
        );
    });

    it("toggles a line comment once a language is set", () => {
        const ed = makeEditor({ value: "print(1)" });
        ed.setLanguage(python());
        ed.toggleComment();
        expect(ed.getValue()).toBe("# print(1)");
        ed.toggleComment();
        expect(ed.getValue()).toBe("print(1)");
    });

    it("re-indents code with reformat()", () => {
        const ed = makeEditor({
            value: "if x:\nprint(1)",
            language: python(),
        });
        ed.reformat();
        expect(ed.getValue()).toBe("if x:\n    print(1)");
    });

    it("leaves plain text alone on reformat()", () => {
        const ed = makeEditor({ value: "a\n  b" });
        ed.reformat();
        expect(ed.getValue()).toBe("a\n  b");
    });

    it("closes brackets as the user types", () => {
        const ed = makeEditor({ value: "" });
        // jsdom can't produce real text input, so call the input handlers
        // (where closeBrackets hooks in) the way the view does.
        const insert = () =>
            ed.view.state.update({ changes: { from: 0, insert: "(" } });
        const handled = ed.view.state
            .facet(EditorView.inputHandler)
            .some((handler) => handler(ed.view, 0, 0, "(", insert));
        expect(handled).toBe(true);
        expect(ed.getValue()).toBe("()");
    });
});

describe("display", () => {
    it("does not highlight the cursor's line", () => {
        const ed = makeEditor({ value: "a\nb" });
        ed.view.dispatch({ selection: { anchor: 2 } });
        expect(ed.dom.querySelector(".cm-activeLine")).toBe(null);
        expect(ed.dom.querySelector(".cm-activeLineGutter")).toBe(null);
    });
});

describe("adjustPaste", () => {
    // jsdom has no ClipboardEvent; CodeMirror only needs clipboardData.
    function paste(ed, text) {
        const event = new Event("paste", { bubbles: true, cancelable: true });
        event.clipboardData = { getData: () => text };
        ed.view.contentDOM.dispatchEvent(event);
        return event;
    }

    function editorAt(value, cursor, adjustPaste, options = {}) {
        const ed = makeEditor({ value, adjustPaste, ...options });
        ed.view.dispatch({ selection: { anchor: cursor } });
        return ed;
    }

    it("passes the whitespace left of the cursor", () => {
        const adjust = vi.fn(() => "X");
        const ed = editorAt("a\n    \nb", 6, adjust);
        const event = paste(ed, "one\ntwo");
        expect(adjust).toHaveBeenCalledWith("one\ntwo", {
            before: "    ",
            indent: "    ",
        });
        expect(event.defaultPrevented).toBe(true);
        expect(ed.getValue()).toBe("a\n    X\nb");
    });

    it("uses the language's indentation on an empty line", () => {
        const adjust = vi.fn(() => null);
        const code = "def f():\n\n";
        const ed = editorAt(code, 9, adjust, { language: python() });
        paste(ed, "one\ntwo");
        expect(adjust).toHaveBeenCalledWith("one\ntwo", {
            before: "",
            indent: "    ",
        });
    });

    it("continues the block on an empty line inside a Python body", () => {
        const adjust = vi.fn(() => null);
        const code = "def f():\n    x = 1\n\n";
        const ed = editorAt(code, code.length - 1, adjust, {
            language: python(),
        });
        paste(ed, "one\ntwo");
        expect(adjust.mock.calls[0][1]).toEqual({ before: "", indent: "    " });
    });

    it("is not asked about a paste after code on the line", () => {
        const adjust = vi.fn(() => "X");
        const ed = editorAt("x = ", 4, adjust);
        paste(ed, "one\ntwo");
        expect(adjust).not.toHaveBeenCalled();
        expect(ed.getValue()).toBe("x = one\ntwo");
    });

    it("pastes as usual when it returns null", () => {
        const ed = editorAt("", 0, () => null);
        paste(ed, "one\ntwo");
        expect(ed.getValue()).toBe("one\ntwo");
    });

    it("reports the adjusted paste as a user edit", () => {
        const onUserEdit = vi.fn();
        const ed = editorAt("", 0, () => "X", { onUserEdit });
        paste(ed, "one\ntwo");
        expect(onUserEdit).toHaveBeenCalled();
    });

    it("is not used when paste is blocked", () => {
        const adjust = vi.fn(() => "X");
        const ed = editorAt("", 0, adjust, { blockPaste: true });
        paste(ed, "one\ntwo");
        expect(adjust).not.toHaveBeenCalled();
        expect(ed.getValue()).toBe("");
    });
});

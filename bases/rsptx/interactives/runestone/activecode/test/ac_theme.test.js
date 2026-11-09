// Tests for ac_theme.js: editors follow the page's light/dark mode, as set
// by PreTeXt (``dark-mode`` class) or Runestone (``data-theme``).
// No jquery-globals import: the editor must work without jQuery.
import { describe, it, expect, beforeEach } from "vitest";
import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { ACEditor } from "../js/ac_editor.js";
import { isDarkPage, registerTheme } from "../js/ac_theme.js";

const root = document.documentElement;

function makeEditor(options = {}) {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    return new ACEditor(parent, { value: "x = 1", ...options });
}

const isDark = (ed) => ed.view.state.facet(EditorView.darkTheme);

// MutationObserver callbacks run as microtasks.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
    document.body.innerHTML = "";
    root.classList.remove("dark-mode");
    root.removeAttribute("data-theme");
    await settle();
});

describe("isDarkPage", () => {
    it("is false on a plain page", () => {
        expect(isDarkPage()).toBe(false);
    });

    it("follows PreTeXt's dark-mode class", () => {
        root.classList.add("dark-mode");
        expect(isDarkPage()).toBe(true);
    });

    it("follows Runestone's data-theme attribute", () => {
        root.setAttribute("data-theme", "dark");
        expect(isDarkPage()).toBe(true);
        root.setAttribute("data-theme", "light");
        expect(isDarkPage()).toBe(false);
    });
});

describe("editors follow the page", () => {
    it("starts light on a light page and dark on a dark one", () => {
        expect(isDark(makeEditor())).toBe(false);
        root.classList.add("dark-mode");
        expect(isDark(makeEditor())).toBe(true);
    });

    it("switches every editor when PreTeXt toggles dark mode", async () => {
        const a = makeEditor();
        const b = makeEditor();
        root.classList.add("dark-mode");
        await settle();
        expect(isDark(a)).toBe(true);
        expect(isDark(b)).toBe(true);
        root.classList.remove("dark-mode");
        await settle();
        expect(isDark(a)).toBe(false);
        expect(isDark(b)).toBe(false);
    });

    it("switches when Runestone's data-theme changes", async () => {
        const ed = makeEditor();
        root.setAttribute("data-theme", "dark");
        await settle();
        expect(isDark(ed)).toBe(true);
        root.setAttribute("data-theme", "light");
        await settle();
        expect(isDark(ed)).toBe(false);
    });

    it("keeps the text, undo history and locks across a switch", async () => {
        const ed = makeEditor({ value: "a\nb\nc" });
        ed.setLockedRegions({ prefix: 2 });
        ed.view.dispatch({ changes: { from: 3, insert: "!" } });
        root.classList.add("dark-mode");
        await settle();
        expect(ed.getValue()).toBe("a\nb!\nc");
        expect(ed.dom.querySelectorAll(".ac-locked-line").length).toBe(1);
        undo(ed.view);
        expect(ed.getValue()).toBe("a\nb\nc");
    });

    it("ignores other class changes on <html>", async () => {
        const ed = makeEditor();
        const before = ed.view.state;
        root.classList.add("some-other-class");
        await settle();
        expect(ed.view.state).toBe(before);
        root.classList.remove("some-other-class");
    });

    it("stops following once destroyed", async () => {
        const ed = makeEditor();
        ed.destroy();
        root.classList.add("dark-mode");
        await settle();
        expect(isDark(ed)).toBe(false);
    });
});

describe("theme registry", () => {
    registerTheme("test-pair", {
        light: EditorView.editorAttributes.of({ "data-test-theme": "light" }),
        dark: [
            EditorView.theme({}, { dark: true }),
            EditorView.editorAttributes.of({ "data-test-theme": "dark" }),
        ],
    });

    it("uses the named theme's light and dark halves", async () => {
        const ed = makeEditor({ theme: "test-pair" });
        expect(ed.dom.getAttribute("data-test-theme")).toBe("light");
        root.classList.add("dark-mode");
        await settle();
        expect(ed.dom.getAttribute("data-test-theme")).toBe("dark");
        expect(isDark(ed)).toBe(true);
    });

    it("falls back to the default theme for an unknown name", () => {
        root.classList.add("dark-mode");
        const ed = makeEditor({ theme: "no-such-theme" });
        expect(isDark(ed)).toBe(true);
        expect(ed.dom.hasAttribute("data-test-theme")).toBe(false);
    });
});

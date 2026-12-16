// Tests for locked regions and highlighted lines in the ActiveCode editor.
// The locked-region rules match CodeMirror 5's markText({readOnly}) as
// ActiveCode configured it (inclusiveLeft on the prefix, inclusiveRight on
// the suffix).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { undo } from "@codemirror/commands";
import { ACEditor } from "../js/ac_editor.js";
import { parseLineList } from "../js/ac_regions.js";

// "PRE\n" is the visible prefix (4 characters) and "SUF" the visible suffix
// (3 characters); the student may edit "student" and type at either end of
// it, i.e. positions 4 through 11.
const CODE = "PRE\nstudent\nSUF";
const LOCKS = { prefix: 4, suffix: 3 };

function makeEditor(value = CODE, locks = LOCKS) {
    const parent = document.body.appendChild(document.createElement("div"));
    const ed = new ACEditor(parent, { value });
    if (locks) ed.setLockedRegions(locks);
    return ed;
}

// An edit as the student would make it.
function edit(ed, from, to, insert = "") {
    ed.view.dispatch({
        changes: { from, to, insert },
        userEvent: insert ? "input.type" : "delete",
    });
}

const lineClasses = (ed, cls) =>
    [...ed.view.contentDOM.querySelectorAll(".cm-line")].map((line) =>
        line.classList.contains(cls),
    );

beforeEach(() => {
    document.body.innerHTML = "";
});

describe("locked prefix and suffix", () => {
    it.each([
        ["right after the prefix", 4, "PRE\nXstudent\nSUF"],
        ["inside the student code", 7, "PRE\nstuXdent\nSUF"],
        ["right before the suffix's line break", 11, "PRE\nstudentX\nSUF"],
    ])("allows typing %s", (where, pos, expected) => {
        const ed = makeEditor();
        edit(ed, pos, pos, "X");
        expect(ed.getValue()).toBe(expected);
    });

    it.each([
        ["at the start of the document", 0],
        ["inside the prefix", 2],
        ["after the suffix's line break", 12],
        ["at the end of the document", CODE.length],
    ])("refuses typing %s", (where, pos) => {
        const ed = makeEditor();
        edit(ed, pos, pos, "X");
        expect(ed.getValue()).toBe(CODE);
    });

    it("refuses Backspace that would join the first line to the prefix", () => {
        const ed = makeEditor();
        edit(ed, 3, 4);
        expect(ed.getValue()).toBe(CODE);
    });

    it("refuses Delete that would join the last line to the suffix", () => {
        const ed = makeEditor();
        edit(ed, 11, 12);
        expect(ed.getValue()).toBe(CODE);
    });

    it("keeps the editable part of an edit that crosses locked text", () => {
        const ed = makeEditor();
        // Select all and type: only the student code is replaced, and the
        // cursor ends after the typed text.
        edit(ed, 0, CODE.length, "X");
        expect(ed.getValue()).toBe("PRE\nX\nSUF");
        expect(ed.view.state.selection.main.head).toBe(5);
    });

    it("lets the student undo an edit that was clipped", () => {
        const ed = makeEditor();
        edit(ed, 0, CODE.length, "X");
        undo(ed.view);
        expect(ed.getValue()).toBe(CODE);
    });

    it("lets code change locked text with setValue", () => {
        const ed = makeEditor();
        ed.setValue("other\ncode");
        expect(ed.getValue()).toBe("other\ncode");
    });

    it("keeps the locks valid after setValue keeps the locked text", () => {
        // The history scrubber puts the prefix and suffix back around an
        // earlier version of the student's code.
        const ed = makeEditor();
        ed.setValue("PRE\nolder\nversion\nSUF");
        edit(ed, 0, 0, "X");
        edit(ed, 17, 17, "!");
        expect(ed.getValue()).toBe("PRE\nolder\nversion!\nSUF");
    });

    it("unlocks when given no regions", () => {
        const ed = makeEditor();
        ed.setLockedRegions();
        edit(ed, 0, 0, "X");
        expect(ed.getValue()).toBe("X" + CODE);
    });

    it("locks just a prefix", () => {
        const ed = makeEditor(CODE, { prefix: 4 });
        edit(ed, CODE.length, CODE.length, "X");
        edit(ed, 0, 0, "X");
        expect(ed.getValue()).toBe(CODE + "X");
    });

    it("locks just a suffix", () => {
        const ed = makeEditor(CODE, { suffix: 3 });
        edit(ed, 0, 0, "X");
        edit(ed, CODE.length + 1, CODE.length + 1, "X");
        expect(ed.getValue()).toBe("X" + CODE);
    });

    it("marks the locked lines", () => {
        const ed = makeEditor();
        expect(lineClasses(ed, "ac-locked-line")).toEqual([true, false, true]);
    });

    it("puts a lock icon on the middle locked line and a bar beside the rest", () => {
        const ed = makeEditor("a\nb\nc\nstudent", { prefix: 6 });
        const gutter = ed.dom.querySelector(".ac-lock-gutter");
        // Skip CodeMirror's hidden spacer, which sizes the gutter.
        const markers = [...gutter.querySelectorAll(".cm-gutterElement")]
            .filter((el) => el.style.visibility !== "hidden")
            .map((el) => el.firstElementChild.className);
        expect(markers).toEqual([
            "ac-lock-bar",
            "ac-lock-marker",
            "ac-lock-bar",
        ]);
    });

    it("shows the lock gutter only while something is locked", () => {
        const ed = makeEditor(CODE, null);
        expect(ed.dom.querySelector(".ac-lock-gutter")).toBeNull();
        ed.setLockedRegions(LOCKS);
        expect(ed.dom.querySelector(".ac-lock-gutter")).toBeTruthy();
        ed.setLockedRegions();
        expect(ed.dom.querySelector(".ac-lock-gutter")).toBeNull();
    });
});

describe("highlighted lines", () => {
    const FIVE = "one\ntwo\nthree\nfour\nfive";

    it("highlights lines from a data-highlight-lines value", () => {
        const ed = makeEditor(FIVE, null);
        ed.setHighlightedLines("1, 3-4, 9");
        expect(lineClasses(ed, "ac-highlight-line")).toEqual([
            true,
            false,
            true,
            true,
            false,
        ]);
    });

    it("replaces the previous highlights", () => {
        const ed = makeEditor(FIVE, null);
        ed.setHighlightedLines([1, 2]);
        ed.setHighlightedLines([5]);
        expect(lineClasses(ed, "ac-highlight-line")).toEqual([
            false,
            false,
            false,
            false,
            true,
        ]);
    });

    it("keeps highlights on their lines as the student adds lines above", () => {
        const ed = makeEditor(FIVE, null);
        ed.setHighlightedLines("2");
        edit(ed, 0, 0, "new\n");
        expect(lineClasses(ed, "ac-highlight-line")).toEqual([
            false,
            false,
            true,
            false,
            false,
            false,
        ]);
    });
});

describe("parseLineList", () => {
    it.each([
        ["1, 3-5", [1, 3, 4, 5]],
        [7, [7]],
        ["", []],
        [null, []],
        ["x, 2", [2]],
    ])("parses %j", (spec, expected) => {
        expect(parseLineList(spec)).toEqual(expected);
    });
});

describe("for screen readers", () => {
    const describedBy = (ed) =>
        ed.view.contentDOM.getAttribute("aria-describedby");
    const description = (ed) =>
        document.getElementById(describedBy(ed))?.textContent ?? null;
    const announcement = (ed) =>
        ed.dom.querySelector(".cm-announced")?.textContent ?? "";
    const LOCKED_EDIT = "Locked lines can't be edited.";

    // The announcement is throttled, and earlier tests refuse edits at the
    // real time; start each test well past the last one.
    let now = Date.now();
    beforeEach(() => {
        now += 60_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
    });
    afterEach(() => vi.restoreAllMocks());

    it("has no description when nothing is locked or highlighted", () => {
        const ed = makeEditor(CODE, null);
        expect(describedBy(ed)).toBe(null);
    });

    it("describes the locked lines", () => {
        const ed = makeEditor("A\nB\nstudent\nC", { prefix: 4, suffix: 1 });
        expect(description(ed)).toBe(
            "Locked lines, which can't be edited: 1 to 2, 4.",
        );
    });

    it("describes the highlighted lines, grouping neighbors", () => {
        const ed = makeEditor("a\nb\nc\nd\ne", null);
        ed.setHighlightedLines([1, 3, 4, 5]);
        expect(description(ed)).toBe("Highlighted lines: 1, 3 to 5.");
    });

    it("describes both from a hidden element", () => {
        const ed = makeEditor();
        ed.setHighlightedLines([2]);
        expect(description(ed)).toBe(
            "Locked lines, which can't be edited: 1, 3. Highlighted lines: 2.",
        );
        expect(document.getElementById(describedBy(ed)).hidden).toBe(true);
    });

    it("follows the lines as the student edits", () => {
        const ed = makeEditor("PRE\na\nb\nSUF");
        ed.setHighlightedLines([3]);
        edit(ed, 5, 5, "\nnew");
        expect(description(ed)).toBe(
            "Locked lines, which can't be edited: 1, 5. Highlighted lines: 4.",
        );
    });

    it("drops the description when the locks go", () => {
        const ed = makeEditor();
        ed.setLockedRegions({});
        expect(describedBy(ed)).toBe(null);
    });

    it("gives each editor its own description", () => {
        expect(describedBy(makeEditor())).not.toBe(describedBy(makeEditor()));
    });

    it("removes the description with the editor", () => {
        const ed = makeEditor();
        const id = describedBy(ed);
        ed.destroy();
        expect(document.getElementById(id)).toBe(null);
    });

    it("announces a refused edit", () => {
        const ed = makeEditor();
        edit(ed, 2, 2, "X");
        expect(ed.getValue()).toBe(CODE);
        expect(announcement(ed)).toBe(LOCKED_EDIT);
    });

    it("announces an edit that was clipped", () => {
        const ed = makeEditor();
        edit(ed, 2, 6);
        expect(ed.getValue()).toBe("PRE\nudent\nSUF");
        expect(announcement(ed)).toBe(LOCKED_EDIT);
    });

    it("says nothing about an allowed edit", () => {
        const ed = makeEditor();
        edit(ed, 6, 6, "X");
        expect(announcement(ed)).toBe("");
    });

    it("says it at most every two seconds as edits keep hitting the lock", () => {
        const ed = makeEditor();
        const region = ed.dom.querySelector(".cm-announced");
        const said = [];
        for (const step of [0, 500, 1000, 600]) {
            now += step;
            region.textContent = "";
            edit(ed, 2, 2, "X");
            said.push(region.textContent === LOCKED_EDIT);
        }
        // At 0, 500, 1500 and 2100 ms
        expect(said).toEqual([true, false, false, true]);
    });
});

describe("announcing the status of the line the cursor moves to", () => {
    // Lines: 1 "PRE" and 4 "SUF" locked, 2 "a" and 3 "b" editable.
    const DOC = "PRE\na\nb\nSUF";
    const LINE = { 1: 0, 2: 4, 3: 6, 4: 8 };

    function editorOnLine(line, highlights = []) {
        const ed = makeEditor(DOC);
        ed.setHighlightedLines(highlights);
        ed.view.dispatch({ selection: { anchor: LINE[line] } });
        return ed;
    }

    // As the arrow keys ("select") and clicks do; null for a move by code.
    function moveToPos(ed, anchor, userEvent = "select") {
        const region = ed.dom.querySelector(".cm-announced");
        region.textContent = "";
        const spec = { selection: { anchor } };
        if (userEvent) spec.userEvent = userEvent;
        ed.view.dispatch(spec);
        return region.textContent;
    }
    const moveTo = (ed, line, userEvent) =>
        moveToPos(ed, LINE[line], userEvent);

    it.each([
        ["editable onto locked", 2, 1, [], "Locked"],
        ["locked onto editable", 1, 2, [], "Editable"],
        ["editable onto highlighted", 2, 3, [3], "Highlighted"],
        [
            "editable onto locked and highlighted",
            2,
            1,
            [1],
            "Locked, highlighted",
        ],
        [
            "locked onto editable and highlighted",
            4,
            3,
            [3],
            "Editable, highlighted",
        ],
        ["locked onto another locked line", 4, 1, [], "Locked"],
        [
            "locked onto a highlighted locked line",
            4,
            1,
            [1],
            "Locked, highlighted",
        ],
        [
            "highlighted onto another highlighted line",
            3,
            2,
            [2, 3],
            "Highlighted",
        ],
    ])("says so moving from %s", (_, from, to, highlights, expected) => {
        expect(moveTo(editorOnLine(from, highlights), to)).toBe(expected);
    });

    it.each([
        ["between editable lines", 2, 3, []],
        ["off a highlighted line onto an editable one", 3, 2, [3]],
    ])("says nothing moving %s", (_, from, to, highlights) => {
        expect(moveTo(editorOnLine(from, highlights), to)).toBe("");
    });

    it("says nothing moving along a locked line", () => {
        expect(moveToPos(editorOnLine(1), 2)).toBe("");
    });

    it("counts a pointer click as a move", () => {
        expect(moveTo(editorOnLine(2), 1, "select.pointer")).toBe("Locked");
    });

    it("says nothing when code moves the cursor", () => {
        expect(moveTo(editorOnLine(2), 1, null)).toBe("");
    });

    it("says nothing while the student types", () => {
        const ed = editorOnLine(2);
        const region = ed.dom.querySelector(".cm-announced");
        region.textContent = "";
        edit(ed, 5, 5, "\nc");
        expect(region.textContent).toBe("");
    });
});

// ***********************************************************************
// |docname| - Locked code and highlighted lines in the ActiveCode editor
// ***********************************************************************
// An ActiveCode can show a read-only *visible prefix* (``^^^!``) and *visible
// suffix* (``===!``) around the student's code, and can highlight lines
// (``data-highlight-lines``). ``regions()`` is the CodeMirror 6 extension for
// both; ``ACEditor`` drives it through ``lockEffects`` and
// ``highlightEffect``.
//
// The locked regions are stored as lengths: the prefix is the first
// ``prefix`` characters and the suffix the last ``suffix`` characters plus
// the line break before them. Locked text never changes, so lengths stay
// valid through any edit or ``setValue`` that keeps the locked text.
//
// Edits follow CodeMirror 5's ``markText({readOnly})`` rules, which ActiveCode
// used before: typing is allowed right after the prefix and right before the
// suffix's line break but not at the very start or end of the document, and
// an edit that crosses into locked text keeps only its editable part.
import {
    Annotation,
    ChangeSet,
    Compartment,
    EditorSelection,
    EditorState,
    RangeSetBuilder,
    StateEffect,
    StateField,
    Transaction,
} from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, gutter } from "@codemirror/view";

// Marks a transaction made by code (``setValue``) rather than by the user.
// It may change locked text, and isn't reported as a student edit.
export const programmatic = Annotation.define();

const setLocks = StateEffect.define();
const setHighlights = StateEffect.define();
const lockGutter = new Compartment();

const locksField = StateField.define({
    create: () => ({ prefix: 0, suffix: 0 }),
    update(locks, tr) {
        for (const effect of tr.effects) {
            if (effect.is(setLocks)) locks = effect.value;
        }
        return locks;
    },
});

// The editable span [from, to] of a document of the given length.
function editableSpan(locks, length) {
    const from = Math.min(locks.prefix, length);
    const to = locks.suffix
        ? Math.max(from, length - locks.suffix - 1)
        : length;
    return { from, to };
}

// Clip the student's edits to the editable span.
const clipToEditable = EditorState.transactionFilter.of((tr) => {
    if (
        !tr.docChanged ||
        tr.annotation(programmatic) ||
        // History only replays edits that were allowed when made.
        tr.isUserEvent("undo") ||
        tr.isUserEvent("redo")
    ) {
        return tr;
    }
    const locks = tr.startState.field(locksField);
    if (!locks.prefix && !locks.suffix) return tr;
    const length = tr.startState.doc.length;
    const span = editableSpan(locks, length);
    const changes = [];
    let clipped = false;
    tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
        const from = Math.max(fromA, span.from);
        const to = Math.min(toA, span.to);
        if (from !== fromA || to !== toA) clipped = true;
        // Wholly inside locked text, including an insertion at the start
        // of the prefix or the end of the suffix.
        if (from > to) return;
        if (from === to && inserted.length === 0) return;
        changes.push({ from, to, insert: inserted });
    });
    if (!clipped) return tr;
    if (changes.length === 0) return [];
    const changeSet = ChangeSet.of(changes, length);
    const last = changes[changes.length - 1];
    return {
        changes: changeSet,
        selection: EditorSelection.cursor(changeSet.mapPos(last.to, 1)),
        userEvent: tr.annotation(Transaction.userEvent),
        scrollIntoView: tr.scrollIntoView,
    };
});

// First and last line numbers (1-based) of each locked region.
function lockedLineRanges(state) {
    const { prefix, suffix } = state.field(locksField);
    const doc = state.doc;
    const ranges = [];
    let prefixLast = 0;
    if (prefix > 0) {
        prefixLast = doc.lineAt(
            Math.max(0, Math.min(prefix, doc.length) - 1),
        ).number;
        ranges.push([1, prefixLast]);
    }
    if (suffix > 0) {
        const first = doc.lineAt(Math.max(0, doc.length - suffix)).number;
        // A suffix sharing a line with the prefix starts after it.
        if (Math.max(first, prefixLast + 1) <= doc.lines) {
            ranges.push([Math.max(first, prefixLast + 1), doc.lines]);
        }
    }
    return ranges;
}

const lockedLine = Decoration.line({ class: "ac-locked-line" });

const lockedLines = EditorView.decorations.compute(
    ["doc", locksField],
    (state) => {
        const builder = new RangeSetBuilder();
        for (const [first, last] of lockedLineRanges(state)) {
            for (let n = first; n <= last; n++) {
                const pos = state.doc.line(n).from;
                builder.add(pos, pos, lockedLine);
            }
        }
        return builder.finish();
    },
);

// The gutter shows a lock icon in the middle line of each locked region
// and a bar beside its other lines.
class LockMarker extends GutterMarker {
    constructor(icon) {
        super();
        this.icon = icon;
    }
    eq(other) {
        return other.icon === this.icon;
    }
    toDOM() {
        const el = document.createElement("div");
        el.className = this.icon ? "ac-lock-marker" : "ac-lock-bar";
        return el;
    }
}
const lockIcon = new LockMarker(true);
const lockBar = new LockMarker(false);

function lockMarkers(state) {
    const builder = new RangeSetBuilder();
    for (const [first, last] of lockedLineRanges(state)) {
        const middle = Math.floor((first + last) / 2);
        for (let n = first; n <= last; n++) {
            const pos = state.doc.line(n).from;
            builder.add(pos, pos, n === middle ? lockIcon : lockBar);
        }
    }
    return builder.finish();
}

const lockGutterExtension = gutter({
    class: "ac-lock-gutter",
    markers: (view) => lockMarkers(view.state),
    initialSpacer: () => lockIcon,
});

const highlightLine = Decoration.line({ class: "ac-highlight-line" });

// Highlights follow their lines as the student edits.
const highlightField = StateField.define({
    create: () => Decoration.none,
    update(decorations, tr) {
        decorations = decorations.map(tr.changes);
        for (const effect of tr.effects) {
            if (!effect.is(setHighlights)) continue;
            const builder = new RangeSetBuilder();
            const lines = [...new Set(effect.value)].sort((a, b) => a - b);
            for (const n of lines) {
                if (n < 1 || n > tr.state.doc.lines) continue;
                const pos = tr.state.doc.line(n).from;
                builder.add(pos, pos, highlightLine);
            }
            decorations = builder.finish();
        }
        return decorations;
    },
    provide: (field) => EditorView.decorations.from(field),
});

// Fills for locked and highlighted lines under any theme: ``&light`` and
// ``&dark`` follow the active theme's ``dark`` flag. Translucent, so the
// selection (drawn behind the text) shows through, and specific enough to
// win over a theme's active-line fill, so a highlighted line keeps its color
// under the cursor. A highlighted locked line shows the highlight.
const regionColors = EditorView.baseTheme({
    "&light .cm-line.ac-locked-line": {
        backgroundColor: "rgba(0, 0, 0, 0.03)",
    },
    "&dark .cm-line.ac-locked-line": {
        backgroundColor: "rgba(255, 255, 255, 0.06)",
    },
    "&light .cm-line.ac-highlight-line": {
        backgroundColor: "rgba(255, 255, 0, 0.1)",
    },
    "&dark .cm-line.ac-highlight-line": {
        backgroundColor: "rgba(255, 255, 43, 0.085)",
    },
});

/** The extension that supports locked regions and highlighted lines. */
export function regions() {
    return [
        regionColors,
        locksField,
        clipToEditable,
        lockedLines,
        highlightField,
        lockGutter.of([]),
    ];
}

/**
 * Effects that lock the first ``prefix`` and last ``suffix`` characters.
 * The lock gutter is shown only while something is locked.
 */
export function lockEffects({ prefix = 0, suffix = 0 } = {}) {
    const locks = { prefix: prefix || 0, suffix: suffix || 0 };
    return [
        setLocks.of(locks),
        lockGutter.reconfigure(
            locks.prefix || locks.suffix ? lockGutterExtension : [],
        ),
    ];
}

/** An effect that highlights these (1-based) line numbers. */
export function highlightEffect(lineNumbers) {
    return setHighlights.of(lineNumbers);
}

/**
 * Parse a ``data-highlight-lines`` value such as ``"1, 3-5"`` into line
 * numbers (here ``[1, 3, 4, 5]``).
 *
 * @param {string|number} spec
 * @returns {number[]}
 */
export function parseLineList(spec) {
    const lines = [];
    for (const part of String(spec ?? "").split(",")) {
        const [start, end] = part
            .trim()
            .split("-")
            .map((n) => parseInt(n));
        if (Number.isNaN(start)) continue;
        const last = Number.isNaN(end) || end === undefined ? start : end;
        for (let n = start; n <= last; n++) lines.push(n);
    }
    return lines;
}

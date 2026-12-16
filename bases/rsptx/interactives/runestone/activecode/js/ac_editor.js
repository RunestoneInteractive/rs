// ***********************************************************************
// |docname| - The CodeMirror 6 editor used by ActiveCode
// ***********************************************************************
// ``ACEditor`` owns one CodeMirror 6 ``EditorView``. It keeps the handful of
// CodeMirror 5 methods that other code calls on ``activecode.editor``
// (``getValue``, ``setValue``, ``refresh``, ``getWrapperElement`` and the
// ``acEditEvent`` flag): the assignment builder's grader preview, LiveCode's
// multi-file support and book authors' own scripts reach into
// ``window.componentMap[id].editor``. Everything CodeMirror-specific
// belongs in this file rather than in the ActiveCode classes.
"use strict";

import { Compartment, EditorState, Prec, Transaction } from "@codemirror/state";
import {
    EditorView,
    crosshairCursor,
    drawSelection,
    dropCursor,
    highlightSpecialChars,
    keymap,
    lineNumbers,
    rectangularSelection,
} from "@codemirror/view";
import {
    defaultKeymap,
    history,
    historyKeymap,
    indentWithTab,
    toggleComment,
} from "@codemirror/commands";
import {
    bracketMatching,
    defaultHighlightStyle,
    getIndentation,
    IndentContext,
    indentOnInput,
    indentRange,
    indentUnit,
    syntaxHighlighting,
} from "@codemirror/language";
import {
    autocompletion,
    closeBrackets,
    closeBracketsKeymap,
    completeAnyWord,
    completionKeymap,
} from "@codemirror/autocomplete";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import {
    highlightEffect,
    lockEffects,
    parseLineList,
    programmatic,
    regions,
} from "./ac_regions.js";
import { editorLayout, pageTheme } from "./ac_theme.js";

// Keyboard trap: an editor that Tab moved focus into lets Tab move focus
// out again; one focused by pointer keeps Tab for indenting. Track whether
// Tab is down when focus arrives, with one pair of listeners per page.
let tabKeyDown = false;
let tabTrackingInstalled = false;
function trackTabKey() {
    if (tabTrackingInstalled) return;
    tabTrackingInstalled = true;
    document.addEventListener("keydown", (e) => {
        if (e.key === "Tab") tabKeyDown = true;
    });
    document.addEventListener("keyup", (e) => {
        if (e.key === "Tab") tabKeyDown = false;
    });
}

/** The values of the ``ac_autocomplete`` course attribute. */
export const AUTOCOMPLETE_MODES = ["off", "on_request", "as_you_type"];

// Words already in the code, for a language with no completions of its own
// (an ActiveCode language the editor doesn't know).
function wordsIfNothingElse(context) {
    const others = context.state
        .languageDataAt("autocomplete", context.pos)
        .filter((source) => source !== wordsIfNothingElse);
    return others.length ? null : completeAnyWord(context);
}

/**
 * The completion extension for an autocomplete mode:
 *
 * - ``off``: none.
 * - ``on_request`` (the default, and for unknown values): Ctrl-Space
 *   completes words already in the code.
 * - ``as_you_type``: the language's own suggestions (see ac_languages.js)
 *   pop up while typing. Nothing is selected until the student arrows into
 *   the list, so Enter still starts a new line.
 */
function completion(mode) {
    if (mode === "off") return [];
    if (mode === "as_you_type") {
        return [
            autocompletion({ selectOnOpen: false }),
            EditorState.languageData.of(() => [
                { autocomplete: wordsIfNothingElse },
            ]),
        ];
    }
    return autocompletion({
        activateOnTyping: false,
        override: [completeAnyWord],
    });
}

export class ACEditor {
    /**
     * @param {HTMLElement} parent - element the editor is appended to
     * @param {object} options
     * @param {string} options.value - initial text
     * @param {number} [options.indent=4] - spaces per indentation level
     * @param {string} [options.label] - accessible name of the editing area
     * @param {import("@codemirror/state").Extension} [options.language] - a
     *     CodeMirror language extension; plain text if omitted
     * @param {string} [options.theme] - a name registered with
     *     ``registerTheme`` in ac_theme.js; the light or dark half is used
     *     to match the page
     * @param {string} [options.autocomplete="on_request"] - one of
     *     ``AUTOCOMPLETE_MODES``
     * @param {boolean} [options.blockPaste=false] - refuse paste and drop
     *     (timed exams)
     * @param {function(string, {before: string, indent: string}): ?string}
     *     [options.adjustPaste] - called with the pasted text when the
     *     cursor has only whitespace (``before``) to its left. ``indent`` is
     *     ``before``, or on an empty line the language's indentation there.
     *     Return the text to insert instead, or null to paste as usual.
     * @param {function(import("@codemirror/view").ViewUpdate)} [options.onUserEdit]
     *     - called after the user (not ``setValue``) changes the text
     * @param {function(KeyboardEvent): boolean} [options.onKeydown] - called
     *     before CodeMirror handles a key; return true to stop CodeMirror
     *     from handling it
     */
    constructor(parent, options = {}) {
        trackTabKey();
        this.options = options;
        // ActiveCode sets this when it has logged the first edit since the
        // last run, and clears it after a run or a programmatic change.
        this.acEditEvent = false;
        this.changeHandlers = new Set();
        this.languageCompartment = new Compartment();
        this.completionCompartment = new Compartment();
        const indent = options.indent || 4;
        this.view = new EditorView({
            parent,
            state: EditorState.create({
                doc: options.value || "",
                extensions: [
                    lineNumbers(),
                    highlightSpecialChars(),
                    history(),
                    drawSelection(),
                    dropCursor(),
                    EditorState.allowMultipleSelections.of(true),
                    indentOnInput(),
                    editorLayout,
                    pageTheme(options.theme),
                    // For a theme that brings no highlight style of its own.
                    syntaxHighlighting(defaultHighlightStyle, {
                        fallback: true,
                    }),
                    bracketMatching(),
                    closeBrackets(),
                    rectangularSelection(),
                    crosshairCursor(),
                    highlightSelectionMatches(),
                    indentUnit.of(" ".repeat(indent)),
                    EditorState.tabSize.of(indent),
                    this.completionCompartment.of(
                        completion(options.autocomplete),
                    ),
                    this.languageCompartment.of(options.language || []),
                    regions(),
                    keymap.of([
                        ...closeBracketsKeymap,
                        ...defaultKeymap,
                        ...searchKeymap,
                        ...historyKeymap,
                        ...completionKeymap,
                        indentWithTab,
                    ]),
                    options.label
                        ? EditorView.contentAttributes.of({
                              "aria-label": options.label,
                          })
                        : [],
                    this.domHandlers(),
                    EditorView.updateListener.of((update) =>
                        this.handleUpdate(update),
                    ),
                ],
            }),
        });
    }

    // Highest precedence so onKeydown sees keys before the keymaps, as
    // CodeMirror 5's "keydown" event did.
    domHandlers() {
        return Prec.highest(
            EditorView.domEventHandlers({
                keydown: (event) => this.options.onKeydown?.(event) === true,
                focus: (event, view) => {
                    view.setTabFocusMode(tabKeyDown);
                    return false;
                },
                paste: (event) => {
                    if (!this.options.blockPaste) {
                        return this.adjustPaste(event);
                    }
                    event.preventDefault();
                    return true;
                },
                drop: (event) => {
                    if (!this.options.blockPaste) return false;
                    event.preventDefault();
                    return true;
                },
            }),
        );
    }

    // Let ``options.adjustPaste`` rewrite a paste at a cursor with only
    // whitespace to its left. Returns true when it did.
    adjustPaste(event) {
        if (!this.options.adjustPaste) return false;
        const text = event.clipboardData?.getData("text/plain");
        const { state } = this.view;
        if (!text || state.selection.ranges.length !== 1) return false;
        const { from } = state.selection.main;
        const line = state.doc.lineAt(from);
        const before = line.text.slice(0, from - line.from);
        if (/\S/.test(before)) return false;
        let indent = before;
        if (before === "" && line.number > 1) {
            // The indentation Enter at the end of the previous line would
            // give, e.g. inside main() for Java. Asking about this line
            // directly gives 0 in an empty Python body.
            const end = state.doc.line(line.number - 1).to;
            const context = new IndentContext(state, { simulateBreak: end });
            const column = getIndentation(context, end);
            if (column > 0) indent = " ".repeat(column);
        }
        const insert = this.options.adjustPaste(text, { before, indent });
        if (insert == null) return false;
        event.preventDefault();
        this.view.dispatch({
            ...state.replaceSelection(insert),
            userEvent: "input.paste",
            scrollIntoView: true,
        });
        return true;
    }

    handleUpdate(update) {
        if (!update.docChanged) return;
        for (const handler of this.changeHandlers) handler(this, update);
        if (!this.options.onUserEdit) return;
        const byUser = update.transactions.some(
            (tr) => tr.docChanged && !tr.annotation(programmatic),
        );
        if (byUser) this.options.onUserEdit(update);
    }

    /** The editor's outer element (``.cm-editor``). */
    get dom() {
        return this.view.dom;
    }

    getValue() {
        return this.view.state.doc.toString();
    }

    /**
     * Replace the whole text. Not reported to ``onUserEdit``; it can still
     * be undone, as in CodeMirror 5. Only the part that differs is replaced,
     * so locked text that both versions share is left alone (and so is
     * the undo history of that text).
     */
    setValue(text) {
        const old = this.getValue();
        if (old === text) return;
        const max = Math.min(old.length, text.length);
        let start = 0;
        while (start < max && old[start] === text[start]) start++;
        let end = 0;
        while (
            end < max - start &&
            old[old.length - 1 - end] === text[text.length - 1 - end]
        ) {
            end++;
        }
        this.view.dispatch({
            changes: {
                from: start,
                to: old.length - end,
                insert: text.slice(start, text.length - end),
            },
            annotations: [
                programmatic.of(true),
                Transaction.userEvent.of("set"),
            ],
        });
    }

    /**
     * Make the first ``prefix`` and last ``suffix`` characters read-only
     * (ActiveCode's visible prefix and suffix). The suffix lock also covers
     * the line break before it. Pass zeros to unlock.
     */
    setLockedRegions({ prefix = 0, suffix = 0 } = {}) {
        this.view.dispatch({ effects: lockEffects({ prefix, suffix }) });
    }

    /**
     * Highlight lines, given 1-based numbers or a ``data-highlight-lines``
     * string such as ``"1, 3-5"``. Lines past the end are ignored, and the
     * highlights follow their lines as the student edits.
     */
    setHighlightedLines(lines) {
        const numbers = Array.isArray(lines) ? lines : parseLineList(lines);
        this.view.dispatch({ effects: highlightEffect(numbers) });
    }

    /** CodeMirror 6 measures itself; kept for callers written for CM5. */
    refresh() {
        this.view.requestMeasure();
    }

    /**
     * CodeMirror 5's ``on("change", handler)``: ``handler(editor, update)``
     * runs after every change to the text, ``setValue`` included. No other
     * CodeMirror 5 event is supported.
     */
    on(event, handler) {
        if (event !== "change") {
            console.warn(
                `ActiveCode editor: no "${event}" event in CodeMirror 6`,
            );
            return;
        }
        this.changeHandlers.add(handler);
    }

    /** CodeMirror 5 name for ``dom``. */
    getWrapperElement() {
        return this.view.dom;
    }

    focus() {
        this.view.focus();
    }

    /** Numbers are pixels; strings are any CSS length. */
    setSize(width, height) {
        const css = (v) => (typeof v === "number" ? `${v}px` : v);
        if (width != null) this.view.dom.style.width = css(width);
        if (height != null) this.view.dom.style.height = css(height);
        this.view.requestMeasure();
    }

    setLanguage(language) {
        this.view.dispatch({
            effects: this.languageCompartment.reconfigure(language || []),
        });
    }

    /** Switch to another of ``AUTOCOMPLETE_MODES``. */
    setAutocomplete(mode) {
        this.view.dispatch({
            effects: this.completionCompartment.reconfigure(completion(mode)),
        });
    }

    toggleComment() {
        return toggleComment(this.view);
    }

    /** Re-indent every line according to the language. */
    reformat() {
        const { state } = this.view;
        const changes = indentRange(state, 0, state.doc.length);
        if (!changes.empty) {
            this.view.dispatch({ changes, userEvent: "input.indent" });
        }
    }

    destroy() {
        this.view.destroy();
    }
}

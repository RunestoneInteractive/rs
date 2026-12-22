import { Editor } from "@tiptap/core";
import { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";

/**
 * The menu over selected text floats outside the page's Tab order, so Alt+F10,
 * the usual shortcut for an editor's toolbar, moves focus onto its first
 * button, and Escape goes back to the text.
 */
export const focusToolbarOnAltF10 =
  (toolbarRef: RefObject<HTMLElement>) =>
  (_view: unknown, event: KeyboardEvent): boolean => {
    if (!event.altKey || event.key !== "F10") {
      return false;
    }
    const button = toolbarRef.current?.querySelector<HTMLButtonElement>("button");

    if (!button || getComputedStyle(button).visibility === "hidden") {
      return false;
    }
    event.preventDefault();
    button.focus();
    return true;
  };

export const returnToEditorOnEscape =
  (editor: Editor | null) => (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      editor?.commands.focus();
    }
  };

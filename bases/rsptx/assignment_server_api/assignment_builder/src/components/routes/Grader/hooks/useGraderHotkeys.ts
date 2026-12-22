import { useEffect } from "react";

import { detectPlatform } from "@/utils/platform";

export interface GraderHotkeyHandlers {
  next?: () => void;

  prev?: () => void;

  nextAttempt?: () => void;

  prevAttempt?: () => void;

  focusGrade?: () => void;

  focusComment?: () => void;

  toggleHideFullCredit?: () => void;

  openHelp?: () => void;
}

interface Options {
  enabled?: boolean;
  /**
   * False turns off the shortcuts that are a single character (the letters and
   * "?"), as WCAG 2.1.4 requires be possible. The arrow keys keep working.
   */
  singleKeyShortcuts?: boolean;
}

const INTERACTIVE_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "summary",
  "textarea",
  "[contenteditable='true']",
  "[role='button']",
  "[role='checkbox']",
  "[role='combobox']",
  "[role='listbox']",
  "[role='menu']",
  "[role='menuitem']",
  "[role='option']",
  "[role='radio']",
  "[role='slider']",
  "[role='spinbutton']",
  "[role='switch']",
  "[role='tab']",
  "[role='textbox']"
].join(",");

const isInteractiveTarget = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null;

export const useGraderHotkeys = (
  handlers: GraderHotkeyHandlers,
  { enabled = true, singleKeyShortcuts = true }: Options = {}
) => {
  useEffect(() => {
    if (!enabled) return;
    const platform = detectPlatform();
    const isMod = (e: KeyboardEvent) => (platform === "mac" ? e.metaKey : e.ctrlKey);

    const onKeyDown = (e: KeyboardEvent) => {
      // A printable key has a one-character name; "ArrowDown" and the like do not.
      if (!singleKeyShortcuts && e.key.length === 1) return;

      if (e.key === "?" && !isMod(e)) {
        if (!isInteractiveTarget(e.target)) {
          e.preventDefault();
          handlers.openHelp?.();
        }
        return;
      }

      if (isInteractiveTarget(e.target) || isMod(e) || e.altKey) return;

      switch (e.key) {
        case "j":
        case "ArrowDown":
          if (handlers.next) {
            e.preventDefault();
            handlers.next();
          }
          break;
        case "k":
        case "ArrowUp":
          if (handlers.prev) {
            e.preventDefault();
            handlers.prev();
          }
          break;
        case "ArrowRight":
          if (handlers.nextAttempt) {
            e.preventDefault();
            handlers.nextAttempt();
          }
          break;
        case "ArrowLeft":
          if (handlers.prevAttempt) {
            e.preventDefault();
            handlers.prevAttempt();
          }
          break;
        case "g":
          handlers.focusGrade?.();
          e.preventDefault();
          break;
        case "c":
          handlers.focusComment?.();
          e.preventDefault();
          break;
        case "h":
          handlers.toggleHideFullCredit?.();
          break;
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled, handlers, singleKeyShortcuts]);
};

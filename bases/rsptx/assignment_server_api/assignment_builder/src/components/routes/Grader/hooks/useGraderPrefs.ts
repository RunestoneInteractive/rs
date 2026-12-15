import { useCallback, useEffect, useState } from "react";

export interface GraderPrefs {
  autoAdvance: boolean;
  /** The letter and "?" shortcuts. WCAG 2.1.4 asks that they can be turned off. */
  singleKeyShortcuts: boolean;
}

const STORAGE_KEY = "rs-grader-prefs-v1";

// The storage event reaches only other tabs; this one tells every user of the
// prefs in this tab, such as the grading page when its shortcuts dialog
// changes a setting.
const CHANGE_EVENT = "rs-grader-prefs-change";

const DEFAULT_PREFS: GraderPrefs = {
  autoAdvance: false,
  singleKeyShortcuts: true
};

const read = (): GraderPrefs => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<GraderPrefs>;

    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return { ...DEFAULT_PREFS };
  }
};

const write = (prefs: GraderPrefs) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
};

export const useGraderPrefs = () => {
  const [prefs, setPrefsState] = useState<GraderPrefs>(() => read());

  const updatePrefs = useCallback((patch: Partial<GraderPrefs>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };

      write(next);
      return next;
    });
    window.dispatchEvent(new CustomEvent<Partial<GraderPrefs>>(CHANGE_EVENT, { detail: patch }));
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setPrefsState(read());
    };
    const onChange = (e: Event) =>
      setPrefsState((prev) => ({ ...prev, ...(e as CustomEvent<Partial<GraderPrefs>>).detail }));

    window.addEventListener("storage", onStorage);
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(CHANGE_EVENT, onChange);
    };
  }, []);

  return { prefs, updatePrefs };
};

import { useMemo } from "react";

import { Platform, detectPlatform } from "@/utils/platform";

export const usePlatform = (): Platform => useMemo(detectPlatform, []);

export const modKeyLabel = (p: Platform) => (p === "mac" ? "⌘" : "Ctrl");
export const altKeyLabel = (p: Platform) => (p === "mac" ? "⌥" : "Alt");
export const shiftKeyLabel = "⇧";

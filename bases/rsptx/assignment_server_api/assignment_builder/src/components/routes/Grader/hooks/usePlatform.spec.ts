import { renderHook } from "@testing-library/react";

import { detectPlatform } from "@/utils/platform";

import { altKeyLabel, modKeyLabel, shiftKeyLabel, usePlatform } from "./usePlatform";

describe("usePlatform", () => {
  it("returns a valid Platform value ('mac' or 'other')", () => {
    const { result } = renderHook(() => usePlatform());

    expect(["mac", "other"]).toContain(result.current);
  });

  it("returns the same value as detectPlatform", () => {
    const { result } = renderHook(() => usePlatform());

    expect(result.current).toBe(detectPlatform());
  });
});

describe("modKeyLabel", () => {
  it("returns the command symbol for mac platform", () => {
    expect(modKeyLabel("mac")).toBe("⌘");
  });

  it("returns 'Ctrl' for non-mac platform", () => {
    expect(modKeyLabel("other")).toBe("Ctrl");
  });
});

describe("altKeyLabel", () => {
  it("returns the option symbol for mac platform", () => {
    expect(altKeyLabel("mac")).toBe("⌥");
  });

  it("returns 'Alt' for non-mac platform", () => {
    expect(altKeyLabel("other")).toBe("Alt");
  });
});

describe("shiftKeyLabel", () => {
  it("is the shift symbol regardless of platform", () => {
    expect(shiftKeyLabel).toBe("⇧");
  });
});

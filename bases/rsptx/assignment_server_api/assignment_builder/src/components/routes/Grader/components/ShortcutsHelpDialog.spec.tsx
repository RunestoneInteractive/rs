import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithMantine, screen } from "@/test/renderWithMantine";

import { ShortcutsHelpDialog } from "./ShortcutsHelpDialog";

const STORAGE_KEY = "rs-grader-prefs-v1";

describe("ShortcutsHelpDialog", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("turns the single-key shortcuts off and on, and remembers the choice", async () => {
    renderWithMantine(<ShortcutsHelpDialog visible onHide={vi.fn()} platform="other" />);

    const toggle = screen.getByRole("switch", { name: "Single-key shortcuts" });

    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription(/speech input/);

    await userEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")).toMatchObject({
      singleKeyShortcuts: false
    });

    await userEvent.click(toggle);
    expect(toggle).toBeChecked();
  });
});

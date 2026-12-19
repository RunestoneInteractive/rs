import { notifications } from "@mantine/notifications";
import { render } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";

import { announce } from "./Announcer";
import { notify } from "./notify";

vi.mock("./Announcer", () => ({ announce: vi.fn() }));

vi.mock("@mantine/notifications", () => ({
  notifications: {
    show: vi.fn(() => "toast-id"),
    update: vi.fn(),
    hide: vi.fn(),
    clean: vi.fn()
  }
}));

describe("notify", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("show wraps a plain string into a brand notification and announces it politely", () => {
    const id = notify.show("Saved draft");

    expect(id).toBe("toast-id");
    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Saved draft", color: "brand", role: "none" })
    );
    expect(announce).toHaveBeenCalledWith("Saved draft", "polite");
  });

  it("success uses teal and a status icon, and the toast is not a live region", () => {
    notify.success("Assignment created");

    const data = vi.mocked(notifications.show).mock.calls[0][0];

    expect(data).toMatchObject({ message: "Assignment created", color: "teal", role: "none" });
    expect(data.icon).toBeTruthy();
    expect(data.autoClose).toBeUndefined();
  });

  it("error persists until dismissed and is announced assertively", () => {
    notify.error("Couldn't save grade. Try again.");

    const data = vi.mocked(notifications.show).mock.calls[0][0];

    expect(data).toMatchObject({
      message: "Couldn't save grade. Try again.",
      color: "red",
      autoClose: false
    });
    expect(data.icon).toBeTruthy();
    expect(data.role).toBe("none");
    expect(announce).toHaveBeenCalledWith("Couldn't save grade. Try again.", "assertive");
  });

  it("announces the title and message together", () => {
    notify.error({ title: "Too many required activities", message: "It stays at 2." });

    const [spoken] = vi.mocked(announce).mock.calls[0];
    const { container } = render(<>{spoken}</>);

    expect(container).toHaveTextContent("Too many required activities. It stays at 2.");
  });

  it("explicit fields on object input override the per-status defaults", () => {
    notify.error({ message: "Slow down", autoClose: 5000, color: "yellow" });

    expect(notifications.show).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Slow down", autoClose: 5000, color: "yellow" })
    );
  });

  it("info uses blue with an icon", () => {
    notify.info("Rosters sync nightly");

    const data = vi.mocked(notifications.show).mock.calls[0][0];

    expect(data).toMatchObject({ color: "blue", role: "none" });
    expect(data.icon).toBeTruthy();
  });

  it("update, hide, and clean delegate to the notifications store", () => {
    notify.update("toast-id", "Still working");
    notify.hide("toast-id");
    notify.clean();

    expect(notifications.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: "toast-id", message: "Still working" })
    );
    expect(notifications.hide).toHaveBeenCalledWith("toast-id");
    expect(notifications.clean).toHaveBeenCalled();
  });
});

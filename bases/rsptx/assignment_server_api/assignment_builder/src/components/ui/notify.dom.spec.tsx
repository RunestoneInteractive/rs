import { notifications } from "@mantine/notifications";
import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { renderWithMantine } from "@/test/renderWithMantine";

import { notify } from "./notify";

describe("notify live region", () => {
  afterEach(() => {
    notifications.clean();
  });

  it("announces exercise updates as a polite live region", async () => {
    renderWithMantine(<div />);

    const persistentRegion = document.querySelector("[data-notification-announcer]");

    expect(persistentRegion).toBeInTheDocument();
    expect(persistentRegion).toHaveTextContent("");

    act(() => {
      notify.success("Added 4 exercises");
    });

    const notification = await screen.findByRole("group");

    expect(notification).toHaveTextContent("Added 4 exercises");
    await waitFor(() => expect(persistentRegion).toHaveTextContent("Added 4 exercises"));
    expect(persistentRegion).toHaveAttribute("aria-live", "polite");
    expect(persistentRegion).toHaveAttribute("aria-atomic", "true");
  });
});

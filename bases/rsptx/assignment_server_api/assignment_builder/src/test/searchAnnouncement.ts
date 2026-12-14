import { act } from "@testing-library/react";
import { onTestFinished, vi } from "vitest";

import { SEARCH_ANNOUNCEMENT_DELAY } from "@/hooks/useSearchAnnouncement";

/**
 * Holds search announcements until settleSearchAnnouncement(), for the rest of
 * the test. Timers are fake meanwhile, so type with fireEvent, not userEvent.
 */
export const holdSearchAnnouncements = () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
};

/** Lets the pause in typing pass, so a held search announcement is made. */
export const settleSearchAnnouncement = () =>
  act(() => {
    vi.advanceTimersByTime(SEARCH_ANNOUNCEMENT_DELAY);
  });

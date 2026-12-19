import { act, renderHook } from "@testing-library/react";

import { SEARCH_ANNOUNCEMENT_DELAY, useSearchAnnouncement } from "./useSearchAnnouncement";

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe("useSearchAnnouncement", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits for typing to pause, even once the message has stopped changing", () => {
    const { result, rerender } = renderHook(
      ({ message, input }) => useSearchAnnouncement(message, input),
      { initialProps: { message: "", input: "" } }
    );

    rerender({ message: "4 of 5 assignments shown.", input: "t" });
    advance(SEARCH_ANNOUNCEMENT_DELAY - 100);
    rerender({ message: "4 of 5 assignments shown.", input: "te" });
    advance(SEARCH_ANNOUNCEMENT_DELAY - 100);

    expect(result.current).toBe("");

    advance(100);

    expect(result.current).toBe("4 of 5 assignments shown.");
  });

  it("announces nothing new when the page first renders", () => {
    const { result } = renderHook(() => useSearchAnnouncement("3 of 3 students shown.", ""));

    expect(result.current).toBe("3 of 3 students shown.");
  });
});

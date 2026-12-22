import { act, fireEvent, renderWithMantine as render, screen } from "@/test/renderWithMantine";

import { ANNOUNCEMENT_SETTLE_DELAY, announce, Announcer } from "./Announcer";

const settle = (ms = ANNOUNCEMENT_SETTLE_DELAY) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe("Announcer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts with empty live regions, then speaks a message once focus settles", () => {
    render(<Announcer />);
    const status = screen.getByRole("status");

    expect(status).toBeEmptyDOMElement();
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();

    act(() => announce("Assignment duplicated"));
    expect(status).toBeEmptyDOMElement();

    settle();
    expect(status).toHaveTextContent("Assignment duplicated");
  });

  it("waits for focus to stop moving, so the message comes after the new focus", () => {
    render(
      <>
        <Announcer />
        <button type="button">Next row</button>
      </>
    );

    act(() => announce("Assignment deleted"));
    settle(ANNOUNCEMENT_SETTLE_DELAY - 100);
    fireEvent.focusIn(screen.getByRole("button", { name: "Next row" }));
    settle(ANNOUNCEMENT_SETTLE_DELAY - 100);

    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    settle(100);
    expect(screen.getByRole("status")).toHaveTextContent("Assignment deleted");
  });

  it("speaks errors in the assertive region", () => {
    render(<Announcer />);

    act(() => announce("Couldn't delete assignment.", "assertive"));
    settle();

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't delete assignment.");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("empties the region first, so the same message twice is spoken twice", () => {
    render(<Announcer />);

    act(() => announce("Assignment deleted"));
    settle();
    act(() => announce("Assignment deleted"));

    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    settle();
    expect(screen.getByRole("status")).toHaveTextContent("Assignment deleted");
  });
});

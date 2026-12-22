import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { useRouteHeadingFocus } from "./useRouteHeadingFocus";

const TestPage = () => {
  const location = useLocation();
  const headingRef = useRouteHeadingFocus(location.pathname);

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1}>
        {location.pathname}
      </h1>
      <Link to="/next">Next page</Link>
      <button type="button">Unrelated action</button>
    </>
  );
};

const AsyncTestPage = ({ ready }: { ready: boolean }) => {
  const location = useLocation();
  const headingRef = useRouteHeadingFocus(location.pathname, true, ready);

  return (
    <>
      {ready && (
        <h1 ref={headingRef} tabIndex={-1}>
          Async page
        </h1>
      )}
      <button type="button">Keep focus</button>
    </>
  );
};

describe("useRouteHeadingFocus", () => {
  it("focuses the heading on initial render and after navigation", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/start"]}>
        <TestPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { level: 1, name: "/start" })).toHaveFocus();

    await user.click(screen.getByRole("link", { name: "Next page" }));

    expect(screen.getByRole("heading", { level: 1, name: "/next" })).toHaveFocus();
  });

  it("does not steal focus when the route is unchanged", async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={["/start"]}>
        <TestPage />
      </MemoryRouter>
    );

    const button = screen.getByRole("button", { name: "Unrelated action" });

    await user.click(button);

    expect(button).toHaveFocus();
  });

  it("focuses when a route first becomes ready but not after a refetch", () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={["/async"]}>
        <AsyncTestPage ready={false} />
      </MemoryRouter>
    );

    rerender(
      <MemoryRouter initialEntries={["/async"]}>
        <AsyncTestPage ready />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Async page" })).toHaveFocus();

    const button = screen.getByRole("button", { name: "Keep focus" });

    button.focus();
    rerender(
      <MemoryRouter initialEntries={["/async"]}>
        <AsyncTestPage ready={false} />
      </MemoryRouter>
    );
    rerender(
      <MemoryRouter initialEntries={["/async"]}>
        <AsyncTestPage ready />
      </MemoryRouter>
    );

    expect(button).toHaveFocus();
  });
});

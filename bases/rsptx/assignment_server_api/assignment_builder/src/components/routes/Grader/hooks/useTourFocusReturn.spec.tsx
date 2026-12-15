import { render, screen } from "@testing-library/react";
import React, { useRef } from "react";
import { describe, expect, it } from "vitest";

import { GraderPageSection } from "../components/GraderPageSection";

import { useTourFocusReturn } from "./useTourFocusReturn";

// The shell in miniature: the Take tour button, and the page section whose
// heading takes focus on a route change unless the tour is running.
const Shell = ({ isDemo, pathname }: { isDemo: boolean; pathname: string }) => {
  const buttonRef = useRef<HTMLButtonElement>(null);

  useTourFocusReturn(isDemo, pathname, buttonRef);

  return (
    <>
      <button ref={buttonRef}>Take tour</button>
      <GraderPageSection heading="Page" pathname={pathname} focusOnRouteChange={!isDemo}>
        <button>Tour step</button>
      </GraderPageSection>
    </>
  );
};

describe("useTourFocusReturn", () => {
  it("returns focus to Take tour when the tour closes on the assignments page", () => {
    const { rerender } = render(<Shell isDemo pathname="/grader" />);

    screen.getByRole("button", { name: "Tour step" }).focus();
    rerender(<Shell isDemo={false} pathname="/grader" />);

    expect(screen.getByRole("button", { name: "Take tour" })).toHaveFocus();
  });

  it("waits for the route back to the assignments page, then wins over the heading", () => {
    const { rerender } = render(<Shell isDemo pathname="/grader/900001" />);

    screen.getByRole("button", { name: "Tour step" }).focus();
    // The demo ends before the navigation back lands.
    rerender(<Shell isDemo={false} pathname="/grader/900001" />);
    rerender(<Shell isDemo={false} pathname="/grader" />);

    expect(screen.getByRole("button", { name: "Take tour" })).toHaveFocus();
  });

  it("leaves focus alone when no tour has run", () => {
    const { rerender } = render(<Shell isDemo={false} pathname="/gradebook" />);

    rerender(<Shell isDemo={false} pathname="/grader" />);

    expect(screen.getByRole("heading", { name: "Page" })).toHaveFocus();
  });
});

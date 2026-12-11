import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GraderPageSection } from "./GraderPageSection";

describe("GraderPageSection", () => {
  it("labels the page region with a level-two heading", () => {
    render(
      <GraderPageSection heading="Assignments" pathname="/grader">
        <p>Page content</p>
      </GraderPageSection>
    );

    const heading = screen.getByRole("heading", { level: 2, name: "Assignments" });

    expect(screen.getByRole("region", { name: "Assignments" })).toBeInTheDocument();
    expect(heading).toHaveFocus();
  });

  it("moves focus to the new heading after client-side navigation", () => {
    const { rerender } = render(
      <GraderPageSection heading="Assignments" pathname="/grader">
        <p>Page content</p>
      </GraderPageSection>
    );

    rerender(
      <GraderPageSection heading="Gradebook" pathname="/gradebook">
        <p>Page content</p>
      </GraderPageSection>
    );

    expect(screen.getByRole("heading", { level: 2, name: "Gradebook" })).toHaveFocus();
  });

  it("leaves focus alone on a route change while the tour runs, and after it ends", () => {
    const { rerender } = render(
      <GraderPageSection heading="Gradebook" pathname="/gradebook" focusOnRouteChange={false}>
        <button type="button">Tour step</button>
      </GraderPageSection>
    );
    const tourStep = screen.getByRole("button", { name: "Tour step" });

    tourStep.focus();
    rerender(
      <GraderPageSection heading="Assignments" pathname="/grader" focusOnRouteChange={false}>
        <button type="button">Tour step</button>
      </GraderPageSection>
    );
    expect(tourStep).toHaveFocus();

    // Turning focus moves back on is not itself a route change.
    rerender(
      <GraderPageSection heading="Assignments" pathname="/grader">
        <button type="button">Tour step</button>
      </GraderPageSection>
    );
    expect(tourStep).toHaveFocus();

    rerender(
      <GraderPageSection heading="Gradebook" pathname="/gradebook">
        <button type="button">Tour step</button>
      </GraderPageSection>
    );
    expect(screen.getByRole("heading", { level: 2, name: "Gradebook" })).toHaveFocus();
  });

  it("does not steal focus when navigating between students on the same question", () => {
    const { rerender } = render(
      <GraderPageSection heading="Question" pathname="/grader/1/questions/2/students/s1">
        <button type="button">Student row</button>
      </GraderPageSection>
    );
    const studentRow = screen.getByRole("button", { name: "Student row" });

    studentRow.focus();
    rerender(
      <GraderPageSection heading="Question" pathname="/grader/1/questions/2/students/s2">
        <button type="button">Student row</button>
      </GraderPageSection>
    );

    expect(studentRow).toHaveFocus();
  });
});

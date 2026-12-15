import type { GraderStudentAnswer } from "@store/grader/grader.logic.api";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { vi } from "vitest";

import { renderWithMantine, screen } from "@/test/renderWithMantine";

import { GradePanel } from "./GradePanel";

const student: GraderStudentAnswer = {
  sid: "ada",
  first_name: "Ada",
  last_name: "Lovelace",
  answer: "",
  attempts: 2,
  score: 4,
  comment: "Good work",
  max_points: 10
};

const renderPanel = (props: Partial<ComponentProps<typeof GradePanel>> = {}) => {
  const onAutoAdvanceChange = vi.fn();

  renderWithMantine(
    <GradePanel
      student={student}
      maxPoints={10}
      score={4}
      comment="Good work"
      status="idle"
      hasPrev
      hasNext
      positionLabel="1 / 3"
      onScoreChange={vi.fn()}
      onCommentChange={vi.fn()}
      onCommentBlur={vi.fn()}
      onScoreBlur={vi.fn()}
      onPrev={vi.fn()}
      onNext={vi.fn()}
      onRetry={vi.fn()}
      autoAdvance={false}
      onAutoAdvanceChange={onAutoAdvanceChange}
      {...props}
    />
  );

  return { onAutoAdvanceChange };
};

describe("GradePanel", () => {
  it("associates grading controls with their accessible labels", () => {
    renderPanel();

    expect(screen.getByLabelText("Points (max 10)")).toBeInTheDocument();
    expect(screen.getByLabelText("Comment")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Ada Lovelace");
  });

  it("titles the panel with the student's name as a heading", () => {
    renderPanel();

    expect(screen.getByRole("heading", { name: "Ada Lovelace", level: 3 })).toBeInTheDocument();
  });

  it("labels and updates the auto-advance switch", async () => {
    const { onAutoAdvanceChange } = renderPanel();

    await userEvent.click(screen.getByLabelText("Auto-advance after save"));

    expect(onAutoAdvanceChange).toHaveBeenCalledWith(true);
  });

  it("offers Undo save only when a save can be undone", async () => {
    const onUndo = vi.fn();

    renderPanel({ onUndo });
    await userEvent.click(screen.getByRole("button", { name: "Undo save" }));

    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("leaves out Undo save without a save to undo", () => {
    renderPanel();

    expect(screen.queryByRole("button", { name: "Undo save" })).not.toBeInTheDocument();
  });

  it("names the J and K shortcuts on Prev and Next while they are on", () => {
    renderPanel();

    expect(screen.getByRole("button", { name: "Previous student (K)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next student (J)" })).toBeInTheDocument();
  });

  it("leaves the shortcuts out of Prev and Next while they are off", () => {
    renderPanel({ singleKeyShortcuts: false });

    expect(screen.getByRole("button", { name: "Previous student" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next student" })).toBeInTheDocument();
  });

  it("shows only the server-provided label for an anonymous student", () => {
    renderPanel({
      student: {
        ...student,
        sid: "opaque-token",
        first_name: undefined,
        last_name: undefined,
        student_label: "Student abc12345",
        anonymous: true
      }
    });

    expect(screen.getByRole("status")).toHaveTextContent("Student abc12345");
    expect(screen.queryByText("opaque-token")).not.toBeInTheDocument();
  });
});

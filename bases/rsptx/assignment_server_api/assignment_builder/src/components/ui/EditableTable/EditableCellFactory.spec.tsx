import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderWithMantine } from "@/test/renderWithMantine";

import { EditableCellFactory } from "./EditableCellFactory";

vi.mock("@/hooks/useTableDropdownOptions", () => ({
  useTableDropdownOptions: () => ({
    autograde: [
      { value: "pct_correct", label: "Percent correct" },
      { value: "all_or_nothing", label: "All or nothing" }
    ],
    which_to_grade: [{ value: "best_answer", label: "Best answer" }]
  })
}));

const factoryProps = {
  fieldName: "points" as const,
  itemId: 11,
  handleMouseDown: vi.fn(),
  handleChange: vi.fn(),
  value: 5,
  questionType: "mchoice",
  isDragging: false
};

const renderFactory = (overrides: Partial<React.ComponentProps<typeof EditableCellFactory>> = {}) =>
  renderWithMantine(
    <EditableCellFactory
      fieldName="points"
      itemId={11}
      handleMouseDown={vi.fn()}
      handleChange={vi.fn()}
      value={5}
      questionType="mchoice"
      isDragging={false}
      {...overrides}
    />
  );

describe("EditableCellFactory", () => {
  it("labels a number cell with its field and row label and a row-unique id", () => {
    renderFactory({ rowLabel: "Question One" });

    const input = screen.getByRole("textbox", { name: "Points for Question One" });

    expect(input).toHaveAttribute("id", "points-11");
  });

  it("labels a dropdown cell with its field and row label and a row-unique id", () => {
    renderFactory({
      fieldName: "autograde",
      value: "pct_correct",
      rowLabel: "Question One"
    });

    const select = screen.getByRole("combobox", { name: "Autograde for Question One" });

    expect(select).toHaveAttribute("id", "autograde-11");
  });

  it("falls back to the row id when no row label is provided", () => {
    renderFactory();

    expect(screen.getByRole("textbox", { name: "Points for row 11" })).toBeInTheDocument();
  });

  it("keeps ids distinct across rows for the same field", () => {
    renderFactory({ itemId: 1 });
    renderFactory({ itemId: 2 });

    expect(document.getElementById("points-1")).not.toBeNull();
    expect(document.getElementById("points-2")).not.toBeNull();
  });

  it("keeps the same input, and so the focus, when its value changes", () => {
    const { rerender } = renderWithMantine(
      <EditableCellFactory {...factoryProps} rowLabel="Question One" />
    );
    const input = screen.getByRole("textbox", { name: "Points for Question One" });

    rerender(<EditableCellFactory {...factoryProps} rowLabel="Question One" value={6} />);

    expect(screen.getByRole("textbox", { name: "Points for Question One" })).toBe(input);
  });

  it("shows a dropdown value set from outside the cell", () => {
    const props = { ...factoryProps, fieldName: "autograde" as const, rowLabel: "Question One" };
    const { rerender } = renderWithMantine(<EditableCellFactory {...props} value="pct_correct" />);

    rerender(<EditableCellFactory {...props} value="all_or_nothing" />);

    expect(screen.getByRole("combobox", { name: "Autograde for Question One" })).toHaveValue(
      "All or nothing"
    );
  });
});

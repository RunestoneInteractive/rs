import userEvent from "@testing-library/user-event";

import { renderWithMantine, screen } from "@/test/renderWithMantine";

import { ExerciseLayout } from "./ExerciseLayout";

const { mockAnnounce } = vi.hoisted(() => ({ mockAnnounce: vi.fn() }));

vi.mock("@/components/ui/Announcer", () => ({ announce: mockAnnounce }));

vi.mock("@/hooks/useFullscreen", () => ({
  useFullscreen: () => ({
    isFullscreen: false,
    toggleFullscreen: vi.fn(),
    exitFullscreen: vi.fn(),
    isSupported: false
  })
}));

vi.mock("../config/stepConfigs", () => ({
  getStepConfig: () => null
}));

vi.mock("@/components/ui/ExerciseTypeTag", () => ({
  ExerciseTypeTag: ({ type }: { type: string }) => <span data-testid="type-tag">{type}</span>
}));

const steps = [{ label: "First" }, { label: "Second" }, { label: "Third" }];

const baseProps = {
  title: "Active Code",
  exerciseType: "activecode",
  isEdit: false,
  steps,
  isCurrentStepValid: () => true,
  isSaving: false,
  stepsValidity: {},
  onCancel: vi.fn(),
  onBack: vi.fn(),
  onNext: vi.fn(),
  onSave: vi.fn(),
  onStepSelect: vi.fn()
};

describe("ExerciseLayout", () => {
  it("shows the create title and a Next button on a non-final step", () => {
    renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0}>
        <div>content</div>
      </ExerciseLayout>
    );

    expect(screen.getByRole("heading", { name: "Create Active Code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Back$/i })).not.toBeInTheDocument();
  });

  it("renders the exercise type tag beside the title", () => {
    renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0}>
        <div>content</div>
      </ExerciseLayout>
    );

    expect(screen.getByTestId("type-tag")).toHaveTextContent("activecode");
  });

  it("shows the Save button on the final step and edit title", async () => {
    const onSave = vi.fn();

    renderWithMantine(
      <ExerciseLayout {...baseProps} isEdit activeStep={2} onSave={onSave}>
        <div>content</div>
      </ExerciseLayout>
    );

    expect(screen.getByRole("heading", { name: "Edit Active Code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Back$/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Save/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("disables Next and lists the failing fields after a failed attempt", () => {
    renderWithMantine(
      <ExerciseLayout
        {...baseProps}
        activeStep={0}
        validation={{
          isValid: false,
          errors: ["Exercise name is required", "Points must be greater than 0"]
        }}
      >
        <div>content</div>
      </ExerciseLayout>
    );

    // Inactive rather than disabled, so it keeps focus.
    expect(screen.getByRole("button", { name: /Next/i })).toHaveAttribute("aria-disabled", "true");
    // The bar changes as the instructor types, so it isn't a live region.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Exercise name is required")).toBeInTheDocument();
    expect(screen.getByText("Points must be greater than 0")).toBeInTheDocument();
  });

  it("speaks what blocks the step when Next is pressed, without leaving it", async () => {
    const onNext = vi.fn();

    mockAnnounce.mockClear();
    renderWithMantine(
      <ExerciseLayout
        {...baseProps}
        onNext={onNext}
        activeStep={0}
        validation={{ isValid: false, errors: ["Exercise name is required"] }}
      >
        <div>content</div>
      </ExerciseLayout>
    );

    await userEvent.click(screen.getByRole("button", { name: /Next/i }));

    expect(onNext).not.toHaveBeenCalled();
    expect(mockAnnounce).toHaveBeenCalledWith("Exercise name is required", "assertive");
  });

  it("focuses its title when it opens, and each later step's heading", () => {
    const { rerender } = renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0}>
        <div>content</div>
      </ExerciseLayout>
    );

    expect(screen.getByRole("heading", { name: "Create Active Code" })).toHaveFocus();

    rerender(
      <ExerciseLayout {...baseProps} activeStep={1}>
        <div>content</div>
      </ExerciseLayout>
    );

    // With no step heading in this test, focus stays on the title.
    expect(screen.getByRole("heading", { name: "Create Active Code" })).toHaveFocus();
  });

  it("keeps Next enabled and shows no validation bar before an attempt", () => {
    renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0}>
        <div>content</div>
      </ExerciseLayout>
    );

    expect(screen.getByRole("button", { name: /Next/i })).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("disables Save on the final step while validation fails", () => {
    renderWithMantine(
      <ExerciseLayout
        {...baseProps}
        activeStep={2}
        validation={{ isValid: false, errors: ["Chapter is required"] }}
      >
        <div>content</div>
      </ExerciseLayout>
    );

    expect(screen.getByRole("button", { name: /Save/i })).toHaveAttribute("aria-disabled", "true");
  });

  it("cancels immediately when the form is not dirty", async () => {
    const onCancel = vi.fn();

    renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0} onCancel={onCancel}>
        <div>content</div>
      </ExerciseLayout>
    );

    await userEvent.click(screen.getByRole("button", { name: /Cancel/i }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Discard changes?")).not.toBeInTheDocument();
  });

  it("asks for confirmation before discarding a dirty form", async () => {
    const onCancel = vi.fn();

    renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0} isDirty onCancel={onCancel}>
        <div>content</div>
      </ExerciseLayout>
    );

    await userEvent.click(screen.getByRole("button", { name: /Cancel/i }));

    expect(onCancel).not.toHaveBeenCalled();
    expect(await screen.findByText("Discard changes?")).toBeInTheDocument();
    expect(
      screen.getByText("Your unsaved changes to this exercise will be lost.")
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("keeps editing when the discard confirm is dismissed", async () => {
    const onCancel = vi.fn();

    renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0} isDirty onCancel={onCancel}>
        <div>content</div>
      </ExerciseLayout>
    );

    await userEvent.click(screen.getByRole("button", { name: /Cancel/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Keep editing" }));

    expect(onCancel).not.toHaveBeenCalled();
  });

  it("keeps the step badges on a single row instead of wrapping", () => {
    const { container } = renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0}>
        <div>content</div>
      </ExerciseLayout>
    );

    const stepsRow = container.querySelector(".mantine-Stepper-steps");

    expect(stepsRow).not.toBeNull();
    expect(stepsRow).not.toHaveAttribute("data-wrap");
  });

  it("selects a step when its stepper button is clicked", async () => {
    const onStepSelect = vi.fn();

    renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0} onStepSelect={onStepSelect}>
        <div>content</div>
      </ExerciseLayout>
    );

    await userEvent.click(screen.getByRole("button", { name: /Second/i }));
    expect(onStepSelect).toHaveBeenCalledWith(1);
  });

  it("keeps each step's accessible name when the visual label is hidden at narrow widths", () => {
    renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={0}>
        <div>content</div>
      </ExerciseLayout>
    );

    for (const step of steps) {
      expect(screen.getByRole("button", { name: step.label })).toHaveAttribute(
        "aria-label",
        step.label
      );
    }
  });

  it("tells screen readers which steps are completed and which is current", () => {
    renderWithMantine(
      <ExerciseLayout {...baseProps} activeStep={1}>
        <div>content</div>
      </ExerciseLayout>
    );

    expect(screen.getByRole("button", { name: "First, completed" })).not.toHaveAttribute(
      "aria-current"
    );
    expect(screen.getByRole("button", { name: "Second" })).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("button", { name: "Third" })).not.toHaveAttribute("aria-current");
  });
});

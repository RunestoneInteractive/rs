import { useForm } from "react-hook-form";
import { vi } from "vitest";

import { fireEvent, renderWithMantine, screen, within } from "@/test/renderWithMantine";
import { Assignment, KindOfAssignment } from "@/types/assignment";

import { AssignmentWizard } from "./AssignmentWizard";

interface HarnessProps {
  wizardStep: "basic" | "type" | "visibility";
  kind?: KindOfAssignment;
  canProceed?: boolean;
  isCreating?: boolean;
  nameError?: string | null;
  onBack?: () => void;
  onNext?: () => void;
  onComplete?: () => void;
  onTypeSelect?: (type: KindOfAssignment) => void;
  onShowNameError?: () => void;
}

const Harness = ({
  wizardStep,
  kind,
  canProceed = true,
  isCreating = false,
  nameError = null,
  onBack = vi.fn(),
  onNext = vi.fn(),
  onComplete = vi.fn(),
  onTypeSelect = vi.fn(),
  onShowNameError = vi.fn()
}: HarnessProps) => {
  const { control, watch, setValue } = useForm<Assignment>({
    defaultValues: {
      name: "",
      description: "",
      duedate: "",
      points: 0,
      kind,
      time_limit: null,
      nofeedback: true,
      nopause: true,
      peer_async_visible: false,
      visible: true,
      visible_on: null,
      hidden_on: null
    } as Partial<Assignment>
  });

  return (
    <AssignmentWizard
      control={control}
      wizardStep={wizardStep}
      nameError={nameError}
      canProceed={canProceed}
      onShowNameError={onShowNameError}
      isCreating={isCreating}
      onBack={onBack}
      onNext={onNext}
      onComplete={onComplete}
      onNameChange={vi.fn()}
      onTypeSelect={onTypeSelect}
      watch={watch}
      setValue={setValue}
    />
  );
};

describe("AssignmentWizard", () => {
  it("renders the stepper with all three step labels", () => {
    renderWithMantine(<Harness wizardStep="basic" />);

    expect(screen.getByText("Basic info")).toBeInTheDocument();
    expect(screen.getByText("Assignment type")).toBeInTheDocument();
    expect(screen.getByText("Visibility")).toBeInTheDocument();
  });

  it("renders the basic info step with name, description and due date fields", () => {
    renderWithMantine(<Harness wizardStep="basic" />);

    expect(
      screen.getByRole("heading", { name: "Step 1 of 3: Basic information" })
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Assignment name")).toHaveAttribute("aria-required", "true");
    expect(screen.getByLabelText("Description")).toBeInTheDocument();
    expect(screen.getByLabelText("Due date")).toBeInTheDocument();
  });

  it("keeps Next available, and without a valid name shows the error at the name field", () => {
    const onNext = vi.fn();
    const onShowNameError = vi.fn();

    renderWithMantine(
      <Harness
        wizardStep="basic"
        canProceed={false}
        onNext={onNext}
        onShowNameError={onShowNameError}
      />
    );

    const next = screen.getByRole("button", { name: /Next/ });

    expect(next).toBeEnabled();
    fireEvent.click(next);

    expect(onShowNameError).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Assignment name")).toHaveFocus();
  });

  it("goes on from the basic step when the name is valid", () => {
    const onNext = vi.fn();
    const onShowNameError = vi.fn();

    renderWithMantine(
      <Harness wizardStep="basic" onNext={onNext} onShowNameError={onShowNameError} />
    );

    fireEvent.click(screen.getByRole("button", { name: /Next/ }));

    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onShowNameError).not.toHaveBeenCalled();
  });

  it("shows the name validation error", () => {
    renderWithMantine(<Harness wizardStep="basic" nameError="Name already exists" />);

    expect(screen.getByText("Name already exists")).toBeInTheDocument();
  });

  it("renders three type cards and marks the selected one with a check badge", () => {
    renderWithMantine(<Harness wizardStep="type" kind="Timed" />);

    const group = screen.getByRole("radiogroup", { name: "Assignment type" });

    expect(within(group).getByRole("radio", { checked: true })).toHaveTextContent("Quiz/Exam");
    expect(within(group).getAllByRole("radio", { checked: false })).toHaveLength(2);
    expect(screen.getByTestId("type-check-badge")).toBeInTheDocument();
  });

  it("moves to the next type with the arrow keys", () => {
    const onTypeSelect = vi.fn();

    renderWithMantine(<Harness wizardStep="type" kind="Regular" onTypeSelect={onTypeSelect} />);

    fireEvent.keyDown(screen.getByRole("radio", { name: /Regular/ }), {
      key: "ArrowDown",
      code: "ArrowDown"
    });

    expect(onTypeSelect).toHaveBeenCalledWith("Timed");
    expect(screen.getByRole("radio", { name: /Quiz\/Exam/ })).toHaveFocus();
  });

  it("calls onTypeSelect with the card type when a type card is clicked", () => {
    const onTypeSelect = vi.fn();

    renderWithMantine(<Harness wizardStep="type" onTypeSelect={onTypeSelect} />);

    fireEvent.click(screen.getByText("Peer"));

    expect(onTypeSelect).toHaveBeenCalledWith("Peer");
  });

  it("shows the settings panel matching the selected kind", () => {
    const { unmount } = renderWithMantine(<Harness wizardStep="type" kind="Regular" />);

    expect(screen.getByText("No additional options")).toBeInTheDocument();
    unmount();

    renderWithMantine(<Harness wizardStep="type" kind="Timed" />);

    expect(screen.getByText("Quiz/Exam settings")).toBeInTheDocument();
    expect(screen.getByText("Allow pause")).toBeInTheDocument();
    expect(screen.getByText("Allow feedback")).toBeInTheDocument();
  });

  it("renders the active step title as the page h1", () => {
    renderWithMantine(<Harness wizardStep="basic" />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Step 1 of 3: Basic information" })
    ).toHaveFocus();
  });

  it("tells screen readers the step in its heading rather than through the visual stepper", () => {
    renderWithMantine(<Harness wizardStep="type" />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Step 2 of 3: Select assignment type" })
    ).toBeInTheDocument();
    expect(document.querySelector(".mantine-Stepper-root")).toHaveAttribute("aria-hidden", "true");
  });

  it("disables Create assignment while the creation request is pending", () => {
    const onComplete = vi.fn();

    renderWithMantine(<Harness wizardStep="visibility" isCreating onComplete={onComplete} />);

    const createButton = screen.getByRole("button", { name: /Create assignment/ });

    expect(createButton).toHaveAttribute("data-loading", "true");

    fireEvent.click(createButton);

    expect(onComplete).not.toHaveBeenCalled();
  });

  it("calls onComplete from the visibility step", () => {
    const onComplete = vi.fn();

    renderWithMantine(<Harness wizardStep="visibility" onComplete={onComplete} />);

    fireEvent.click(screen.getByRole("button", { name: /Create assignment/ }));

    expect(onComplete).toHaveBeenCalled();
  });

  it("calls onBack from any step", () => {
    const onBack = vi.fn();

    renderWithMantine(<Harness wizardStep="type" onBack={onBack} />);

    fireEvent.click(screen.getByRole("button", { name: /Back/ }));

    expect(onBack).toHaveBeenCalled();
  });
});

import { useForm } from "react-hook-form";
import { vi } from "vitest";

import { fireEvent, renderWithMantine, screen } from "@/test/renderWithMantine";
import { Assignment, KindOfAssignment } from "@/types/assignment";

import { AssignmentEdit } from "./AssignmentEdit";

const exercisesSelectorMock = vi.fn(() => ({
  isExercisesError: false,
  isExercisesLoading: false
}));

vi.mock("@/hooks/useExercisesSelector", () => ({
  useExercisesSelector: () => exercisesSelectorMock()
}));

const hasApiKeyMock = vi.fn(() => ({
  data: { hasApiKey: true, asyncLlmModesEnabled: true, asyncConditionsEnabled: false }
}));

vi.mock("@store/assignmentExercise/assignmentExercise.logic.api", () => ({
  useHasApiKeyQuery: () => hasApiKeyMock()
}));

vi.mock("../reading/AssignmentReadings", () => ({
  AssignmentReadings: () => <div data-testid="readings-tab" />
}));

vi.mock(
  "@components/routes/AssignmentBuilder/components/exercises/AssignmentExercisesList",
  () => ({
    AssignmentExercises: () => <div data-testid="exercises-tab" />
  })
);

interface AssignmenTestComponentProps {
  kind?: KindOfAssignment;
  blindGrading?: boolean;
  isCollapsed?: boolean;
  activeTab?: "basic" | "readings" | "exercises";
  onTabChange?: (tab: "basic" | "readings" | "exercises") => void;
  onCollapse?: () => void;
  onBack?: () => void;
  nameError?: string | null;
}

const makeAssignment = (kind: KindOfAssignment, blindGrading = false): Assignment =>
  ({
    id: 7,
    name: "Homework 3",
    description: "",
    duedate: "2026-06-20T10:00:00",
    points: 12,
    kind,
    time_limit: null,
    nofeedback: true,
    nopause: true,
    peer_async_visible: false,
    visible: true,
    visible_on: null,
    hidden_on: null,
    enforce_due: false,
    blind_grading: blindGrading
  }) as Assignment;

const AssignmenTestComponent = ({
  kind = "Regular",
  blindGrading = false,
  isCollapsed = false,
  activeTab = "basic",
  onTabChange = vi.fn(),
  onCollapse = vi.fn(),
  onBack = vi.fn(),
  nameError = null
}: AssignmenTestComponentProps) => {
  const assignment = makeAssignment(kind, blindGrading);
  const { control, watch, setValue } = useForm<Assignment>({ defaultValues: assignment });

  return (
    <AssignmentEdit
      control={control}
      selectedAssignment={assignment}
      isCollapsed={isCollapsed}
      activeTab={activeTab}
      onCollapse={onCollapse}
      onBack={onBack}
      onTabChange={onTabChange}
      onTypeSelect={vi.fn()}
      watch={watch as (name: string) => unknown}
      setValue={setValue}
      nameError={nameError}
    />
  );
};

describe("AssignmentEdit", () => {
  beforeEach(() => {
    exercisesSelectorMock.mockReturnValue({
      isExercisesError: false,
      isExercisesLoading: false
    });
  });

  it("renders the assignment name and the section papers for a Regular assignment", () => {
    renderWithMantine(<AssignmenTestComponent kind="Regular" />);

    expect(screen.getByRole("heading", { level: 1, name: "Homework 3" })).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Details" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Schedule" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Scoring" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Visibility" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Behavior" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Peer settings" })).not.toBeInTheDocument();
  });

  it("shows the Behavior section and time limit only for Timed assignments", () => {
    renderWithMantine(<AssignmenTestComponent kind="Timed" />);

    expect(screen.getByRole("heading", { name: "Behavior" })).toBeInTheDocument();
    expect(screen.getByText("Time limit")).toBeInTheDocument();
    expect(screen.getByText("Allow pause")).toBeInTheDocument();
    expect(screen.getByText("Allow feedback")).toBeInTheDocument();
  });

  it("shows the Peer settings section only for Peer assignments", () => {
    renderWithMantine(<AssignmenTestComponent kind="Peer" />);

    expect(screen.getByRole("heading", { name: "Peer settings" })).toBeInTheDocument();
    expect(screen.getByText("Show async peer")).toBeInTheDocument();
  });

  it("lets an instructor enable anonymous delegated grading", () => {
    renderWithMantine(<AssignmenTestComponent />);

    const toggle = screen.getByRole("switch", { name: /^Anonymous delegated grading/ });

    expect(toggle).not.toBeChecked();
    expect(
      screen.getByText(
        "Course graders can grade this assignment without seeing student names. Instructors retain identity access."
      )
    ).toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toBeChecked();
  });

  it("marks the active rail item and calls onTabChange when another item is clicked", () => {
    const onTabChange = vi.fn();

    renderWithMantine(<AssignmenTestComponent activeTab="basic" onTabChange={onTabChange} />);

    expect(screen.getByRole("button", { name: /Basic info/ })).toHaveAttribute(
      "aria-current",
      "true"
    );

    fireEvent.click(screen.getByRole("button", { name: /Readings/ }));

    expect(onTabChange).toHaveBeenCalledWith("readings");
  });

  it("hides rail labels when collapsed and keeps icon buttons clickable", () => {
    const onTabChange = vi.fn();

    renderWithMantine(<AssignmenTestComponent isCollapsed onTabChange={onTabChange} />);

    expect(screen.queryByText("Basic info")).not.toBeInTheDocument();
    expect(screen.queryByText("Assignment editor")).not.toBeInTheDocument();

    const railButtons = screen
      .getAllByRole("button")
      .filter((button) => button.getAttribute("aria-current") === "true");

    fireEvent.click(railButtons[0]);

    expect(onTabChange).toHaveBeenCalledWith("basic");
  });

  it("renders the readings tab content when activeTab is readings", () => {
    renderWithMantine(<AssignmenTestComponent activeTab="readings" />);

    expect(screen.getByTestId("readings-tab")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Details" })).not.toBeInTheDocument();
  });

  it("renders an error panel when exercises fail to load", () => {
    exercisesSelectorMock.mockReturnValue({
      isExercisesError: true,
      isExercisesLoading: false
    });

    renderWithMantine(<AssignmenTestComponent />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Couldn't load this assignment" })
    ).toBeInTheDocument();
  });

  it("marks the name required and shows its error", () => {
    renderWithMantine(<AssignmenTestComponent nameError="Assignment name is required" />);

    const name = screen.getByRole("textbox", { name: /Assignment name/ });

    expect(name).toHaveAttribute("aria-required", "true");
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAccessibleDescription(/Assignment name is required/);
  });
});

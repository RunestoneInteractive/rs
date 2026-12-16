import { act, fireEvent, screen } from "@testing-library/react";

import { renderWithMantine } from "@/test/renderWithMantine";

import { CreateExercise } from "./CreateExercise";

let routedType: string | null = null;
const updateExerciseType = vi.fn();
const updateExerciseViewMode = vi.fn();
const { openConfirmModal } = vi.hoisted(() => ({ openConfirmModal: vi.fn() }));

vi.mock("@mantine/modals", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@mantine/modals")>();

  return {
    ...actual,
    modals: { ...actual.modals, openConfirmModal }
  };
});

vi.mock("@components/routes/AssignmentBuilder/hooks/useAssignmentRouting", () => ({
  useAssignmentRouting: () => ({
    exerciseType: routedType,
    updateExerciseType,
    updateExerciseViewMode
  })
}));

vi.mock("react-redux", () => ({
  useSelector: () => [{ value: "python", label: "Python" }]
}));

vi.mock("./components/ExerciseFactory", () => ({
  ExerciseFactory: ({
    type,
    initialData,
    onCancel,
    onSave
  }: {
    type: string;
    initialData?: { statement?: string; name?: string };
    onCancel?: () => void;
    onSave?: (exercise: { name: string; question_type: string }) => Promise<void>;
  }) => (
    <div data-testid="factory">
      {type}
      <span data-testid="factory-statement">{initialData?.statement ?? ""}</span>
      <span data-testid="factory-name">{initialData?.name ?? ""}</span>
      <button type="button" onClick={() => onCancel?.()}>
        factory-cancel
      </button>
      <button
        type="button"
        onClick={() => onSave?.({ name: "exercise_20261214_1234", question_type: type })}
      >
        save-generated-name
      </button>
      <button type="button" onClick={() => onSave?.({ name: "custom-name", question_type: type })}>
        save-custom-name
      </button>
    </div>
  )
}));

vi.mock("./components/ExerciseTypeSelect", () => ({
  ExerciseTypeSelect: ({ onSelect }: { onSelect: (type: string) => void }) => (
    <button type="button" onClick={() => onSelect("mchoice")}>
      pick-mchoice
    </button>
  )
}));

vi.mock("./components/ImportQuestionJsonModal", () => ({
  ImportQuestionJsonModal: ({
    opened,
    onApply,
    initialJson
  }: {
    opened: boolean;
    onApply: (type: string, data: { statement: string; name: string }) => void;
    initialJson?: string;
  }) =>
    opened ? (
      <div>
        <span data-testid="modal-initial-json">{initialJson ?? ""}</span>
        <button
          type="button"
          onClick={() => onApply("mchoice", { statement: "from-json", name: "replacement-name" })}
        >
          apply-import
        </button>
      </div>
    ) : null
}));

beforeEach(() => {
  routedType = null;
  updateExerciseType.mockClear();
  updateExerciseViewMode.mockClear();
  openConfirmModal.mockClear();
});

describe("CreateExercise", () => {
  it("shows the type-selection view when no type is selected", () => {
    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={vi.fn()} />);

    expect(screen.getByText("Select exercise type")).toBeInTheDocument();
  });

  it("shows the edit title in edit mode without a type", () => {
    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={vi.fn()} isEdit />);

    expect(screen.getByText("Edit exercise type")).toBeInTheDocument();
  });

  it("calls onCancel from the Cancel button in the type-selection view", () => {
    const onCancel = vi.fn();

    renderWithMantine(<CreateExercise onCancel={onCancel} onSave={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalled();
  });

  it("selecting a type renders the exercise factory and updates routing", () => {
    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "pick-mchoice" }));

    expect(updateExerciseType).toHaveBeenCalledWith("mchoice");
    expect(screen.getByTestId("factory")).toHaveTextContent("mchoice");
  });

  it("renders the factory directly when a type is already routed", () => {
    routedType = "activecode";

    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={vi.fn()} />);

    expect(screen.getByTestId("factory")).toHaveTextContent("activecode");
  });

  it("confirms before creating an exercise with a generated name", async () => {
    routedType = "mchoice";
    const onSave = vi.fn().mockResolvedValue(undefined);

    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "save-generated-name" }));

    expect(openConfirmModal).toHaveBeenCalledTimes(1);
    const confirmModal = openConfirmModal.mock.calls[0][0];

    expect(confirmModal).toEqual(
      expect.objectContaining({
        title: "Use generated exercise name?",
        centered: true,
        size: 440,
        radius: "xl",
        labels: { confirm: "Use generated name", cancel: "Cancel" },
        cancelProps: { variant: "default" },
        groupProps: expect.objectContaining({ grow: true, gap: "sm" })
      })
    );
    expect(confirmModal.children).toBeTruthy();
    renderWithMantine(<>{confirmModal.children}</>);
    expect(screen.getByText("The following name was generated automatically:")).toBeInTheDocument();
    expect(screen.getByText("exercise_20261214_1234")).toBeInTheDocument();
    expect(
      screen.getByText("Once saved, the exercise name cannot be changed.")
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    await act(async () => confirmModal.onConfirm());

    expect(onSave).toHaveBeenCalledWith({
      name: "exercise_20261214_1234",
      question_type: "mchoice"
    });
  });

  it("does not create the exercise when generated-name confirmation is canceled", () => {
    routedType = "mchoice";
    const onSave = vi.fn().mockResolvedValue(undefined);

    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "save-generated-name" }));
    openConfirmModal.mock.calls[0][0].onCancel();

    expect(onSave).not.toHaveBeenCalled();
  });

  it("creates an exercise with a custom name without confirmation", () => {
    routedType = "mchoice";
    const onSave = vi.fn().mockResolvedValue(undefined);

    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "save-custom-name" }));

    expect(openConfirmModal).not.toHaveBeenCalled();
    expect(onSave).toHaveBeenCalledWith({ name: "custom-name", question_type: "mchoice" });
  });

  it("does not confirm a generated-looking name while editing", () => {
    const onSave = vi.fn().mockResolvedValue(undefined);

    renderWithMantine(
      <CreateExercise
        onCancel={vi.fn()}
        onSave={onSave}
        isEdit
        initialData={{ question_type: "mchoice" }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "save-generated-name" }));

    expect(openConfirmModal).not.toHaveBeenCalled();
    expect(onSave).toHaveBeenCalled();
  });

  it("shows the Paste JSON button on the type-selection view", () => {
    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Paste JSON" })).toBeInTheDocument();
  });

  it("importing JSON renders the factory pre-filled with the chosen type", () => {
    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Paste JSON" }));
    fireEvent.click(screen.getByRole("button", { name: "apply-import" }));

    expect(updateExerciseType).toHaveBeenCalledWith("mchoice");
    expect(screen.getByTestId("factory")).toHaveTextContent("mchoice");
    expect(screen.getByTestId("factory-statement")).toHaveTextContent("from-json");
  });

  it("does not leak imported data into a manually selected type", () => {
    renderWithMantine(<CreateExercise onCancel={vi.fn()} onSave={vi.fn()} />);

    // Import JSON, then return to the type-selection view and pick a type by hand.
    fireEvent.click(screen.getByRole("button", { name: "Paste JSON" }));
    fireEvent.click(screen.getByRole("button", { name: "apply-import" }));
    expect(screen.getByTestId("factory-statement")).toHaveTextContent("from-json");

    fireEvent.click(screen.getByRole("button", { name: "factory-cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "pick-mchoice" }));

    // The freshly chosen type must start blank, not carry the prior import.
    expect(screen.getByTestId("factory-statement")).toHaveTextContent("");
  });

  it("offers a View / Replace JSON button in edit mode", () => {
    renderWithMantine(
      <CreateExercise
        onCancel={vi.fn()}
        onSave={vi.fn()}
        isEdit
        initialData={{ question_type: "mchoice" }}
      />
    );

    expect(screen.getByRole("button", { name: "View / Replace JSON" })).toBeInTheDocument();
  });

  it("edit-mode View / Replace JSON reflects a replacement, not the original", () => {
    renderWithMantine(
      <CreateExercise
        onCancel={vi.fn()}
        onSave={vi.fn()}
        isEdit
        initialData={{
          question_type: "mchoice",
          name: "original-name",
          statement: "original-statement",
          optionList: []
        }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "View / Replace JSON" }));
    expect(screen.getByTestId("modal-initial-json")).toHaveTextContent("original-statement");

    // Replace the JSON; the modal must now show the new content, not the stale original.
    fireEvent.click(screen.getByRole("button", { name: "apply-import" }));

    expect(screen.getByTestId("modal-initial-json")).toHaveTextContent("from-json");
    expect(screen.getByTestId("modal-initial-json")).not.toHaveTextContent("original-statement");
    expect(screen.getByTestId("factory-name")).toHaveTextContent("original-name");
    expect(screen.getByTestId("factory-name")).not.toHaveTextContent("replacement-name");
  });
});

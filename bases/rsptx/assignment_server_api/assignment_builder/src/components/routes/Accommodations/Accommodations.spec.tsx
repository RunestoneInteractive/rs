import type { Accommodation } from "@store/grader/grader.logic.api";
import userEvent from "@testing-library/user-event";

import { renderWithMantine, screen, waitFor, within } from "@/test/renderWithMantine";

import { Accommodations } from "./Accommodations";

const mocks = vi.hoisted(() => ({
  upsert: vi.fn(),
  remove: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  saving: false,
  accommodations: [] as Accommodation[]
}));

vi.mock("@store/assignment/assignment.logic.api", () => ({
  useGetAssignmentsQuery: () => ({
    data: [{ id: 42, name: "Chapter quiz" }],
    isLoading: false
  })
}));

vi.mock("@store/grader/grader.logic.api", () => ({
  useGetAccommodationsQuery: () => ({
    data: { accommodations: mocks.accommodations },
    isLoading: false,
    isError: false
  }),
  useUpsertAccommodationMutation: () => [mocks.upsert, { isLoading: mocks.saving }],
  useDeleteAccommodationMutation: () => [mocks.remove, { isLoading: false }]
}));

vi.mock("@/components/ui/notify", () => ({
  notify: { success: mocks.success, error: mocks.error }
}));

vi.mock("@/components/routes/Grader/components/StudentMultiSelect", () => ({
  StudentMultiSelect: ({
    onChange,
    error
  }: {
    onChange: (sids: string[]) => void;
    error?: string | null;
  }) => (
    <>
      <button type="button" onClick={() => onChange(["student1"])}>
        Select student
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  )
}));

const row = (over: Partial<Accommodation>): Accommodation => ({
  row_id: 7,
  course_id: 1,
  sid: "student1",
  assignment_id: "Chapter quiz",
  duedate: 2,
  time_limit: 1.5,
  visible: true,
  allowLink: false,
  ...over
});

const renderPage = () => renderWithMantine(<Accommodations />);

const confirmDeletion = async () => {
  const dialog = await screen.findByRole("dialog", { name: "Delete accommodation" });

  await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.accommodations = [row({})];
  mocks.saving = false;
  mocks.upsert.mockReturnValue({ unwrap: () => Promise.resolve() });
  mocks.remove.mockImplementation((rowId: number) => ({
    unwrap: () => {
      mocks.accommodations = mocks.accommodations.filter((a) => a.row_id !== rowId);
      return Promise.resolve();
    }
  }));
});

describe("Accommodations", () => {
  it("names the page in the browser tab", () => {
    renderPage();
    expect(document.title).toBe("Manage accommodations — Runestone Academy");
  });

  it("focuses its heading when the page opens", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Manage accommodations" })).toHaveFocus();
  });

  it("saves an all-assignment accommodation through the unified API", async () => {
    renderPage();

    await userEvent.click(screen.getByRole("button", { name: "Select student" }));
    await userEvent.click(screen.getByRole("button", { name: "Save accommodation" }));

    await waitFor(() => {
      expect(mocks.upsert).toHaveBeenCalledWith({
        sids: ["student1"],
        assignment_id: null,
        duedate: 0,
        time_limit: 1,
        visible: false,
        allowLink: false
      });
    });
    expect(mocks.success).toHaveBeenCalledWith("Accommodation saved");
  });

  it("says a student is needed when saving with none, until one is selected", async () => {
    renderPage();
    const save = screen.getByRole("button", { name: "Save accommodation" });

    expect(save).toBeEnabled();
    await userEvent.click(save);

    expect(screen.getByRole("alert")).toHaveTextContent("Select at least one student.");
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(save).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "Select student" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps Save focusable while it saves and ignores presses meanwhile", async () => {
    mocks.saving = true;
    renderPage();

    await userEvent.click(screen.getByRole("button", { name: "Select student" }));
    const save = screen.getByRole("button", { name: "Save accommodation" });

    expect(save).toBeEnabled();
    expect(save).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(save);
    expect(save).toHaveFocus();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("names each Delete button by the student and assignment", () => {
    mocks.accommodations = [row({}), row({ row_id: 8, assignment_id: null })];
    renderPage();

    expect(
      screen.getByRole("button", { name: "Delete accommodation for student1 on Chapter quiz" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete accommodation for student1 on every assignment" })
    ).toBeInTheDocument();
  });

  it("deletes only after confirmation", async () => {
    renderPage();

    await userEvent.click(screen.getByRole("button", { name: /^Delete accommodation for/ }));
    const dialog = await screen.findByRole("dialog", { name: "Delete accommodation" });

    expect(dialog).toHaveTextContent(
      "Delete the accommodation for student1 on Chapter quiz? This can't be undone."
    );
    expect(mocks.remove).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("moves focus to the next row's Delete button after a delete", async () => {
    mocks.accommodations = [
      row({}),
      row({ row_id: 8, sid: "student2" }),
      row({ row_id: 9, sid: "student3" })
    ];
    renderPage();

    await userEvent.click(screen.getByRole("button", { name: /for student2/ }));
    await confirmDeletion();

    await waitFor(() => expect(screen.getByRole("button", { name: /for student3/ })).toHaveFocus());
    expect(mocks.remove).toHaveBeenCalledWith(8);
    expect(mocks.success).toHaveBeenCalledWith("Accommodation deleted");
  });

  it("moves focus to the previous row's Delete button after deleting the last row", async () => {
    mocks.accommodations = [row({}), row({ row_id: 8, sid: "student2" })];
    renderPage();

    await userEvent.click(screen.getByRole("button", { name: /for student2/ }));
    await confirmDeletion();

    await waitFor(() => expect(screen.getByRole("button", { name: /for student1/ })).toHaveFocus());
  });

  it("moves focus to the table's heading when no accommodation is left", async () => {
    renderPage();

    await userEvent.click(screen.getByRole("button", { name: /for student1/ }));
    await confirmDeletion();

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Current accommodations" })).toHaveFocus()
    );
    expect(screen.getByText("No accommodations have been configured.")).toBeInTheDocument();
  });
});

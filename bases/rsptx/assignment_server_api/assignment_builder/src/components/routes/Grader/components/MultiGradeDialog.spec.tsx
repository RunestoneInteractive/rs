import type { GraderAnswersResponse, GraderQuestionStats } from "@store/grader/grader.logic.api";
import userEvent from "@testing-library/user-event";

import { renderWithMantine, screen, waitFor } from "@/test/renderWithMantine";

import { MultiGradeDialog } from "./MultiGradeDialog";

const { mockSave, mockRecompute, roster, answers } = vi.hoisted(() => ({
  mockSave: vi.fn(),
  mockRecompute: vi.fn(),
  roster: [
    { username: "alice", first_name: "Alice", last_name: "Adams" },
    { username: "bob", first_name: "Bob", last_name: "Brown" }
  ],
  answers: {
    question: { id: 7, name: "q1", question_type: "shortanswer", max_points: 5 },
    answers: [{ sid: "alice", first_name: "Alice", last_name: "Adams", answer: "x", attempts: 1 }]
  } as GraderAnswersResponse
}));

vi.mock("@store/grader/grader.logic.api", () => ({
  useGetCourseRosterQuery: () => ({ data: roster }),
  useGetGraderAnswersQuery: () => ({ data: answers, isLoading: false }),
  useSaveGradeMutation: () => [mockSave],
  useRecomputeTotalsMutation: () => [mockRecompute, { isLoading: false }]
}));

vi.mock("./StudentMultiSelect", () => ({ StudentMultiSelect: () => null }));
vi.mock("./questionTypes", () => ({ CompactAnswerView: () => null }));

const question: GraderQuestionStats = {
  id: 7,
  name: "q1",
  question_type: "shortanswer",
  points: 5,
  answered_count: 1,
  total_attempts: 1,
  correct_count: 0,
  average_score: 0
};

const resolved = () => ({ unwrap: () => Promise.resolve({}) });
const rejected = () => ({ unwrap: () => Promise.reject(new Error("boom")) });

const renderDialog = () =>
  renderWithMantine(
    <MultiGradeDialog visible onHide={vi.fn()} assignmentId={42} questions={[question]} />
  );

const applyToClass = async (score: string) => {
  await userEvent.type(screen.getByLabelText(/Score \(applied/), score);
  const apply = screen.getByRole("button", { name: "Apply" });

  await userEvent.click(apply);
  return apply;
};

beforeEach(() => {
  vi.clearAllMocks();
  mockSave.mockImplementation(resolved);
  mockRecompute.mockImplementation(resolved);
});

describe("MultiGradeDialog", () => {
  it("reports the saved grades in the dialog and keeps focus on Apply", async () => {
    renderDialog();
    const apply = await applyToClass("2");

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved 2 grades."));
    expect(mockSave).toHaveBeenCalledTimes(2);
    expect(apply).toHaveFocus();
  });

  it("reports grades that couldn't be saved", async () => {
    mockSave.mockImplementationOnce(rejected);
    renderDialog();
    await applyToClass("2");

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Saved 1 of 2 grades. 1 couldn't be saved. Try again."
      )
    );
  });

  it("keeps Apply focusable but inactive until there is a score", async () => {
    renderDialog();
    const apply = screen.getByRole("button", { name: "Apply" });

    expect(apply).toBeEnabled();
    expect(apply).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(apply);
    expect(mockSave).not.toHaveBeenCalled();
  });

  it("reports the recompute and keeps focus on its button", async () => {
    renderDialog();
    await applyToClass("2");
    const recompute = await screen.findByRole("button", { name: "Recompute totals (2)" });

    await userEvent.click(recompute);

    expect(mockRecompute).toHaveBeenCalledWith({ assignment_id: 42, sids: ["alice", "bob"] });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Recomputed totals for 2 students.")
    );
    expect(recompute).toHaveFocus();
  });

  it("reports a failed recompute", async () => {
    mockRecompute.mockImplementation(rejected);
    renderDialog();
    await applyToClass("2");
    await userEvent.click(await screen.findByRole("button", { name: "Recompute totals (2)" }));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Couldn't recompute totals. Try again.")
    );
    expect(screen.getByRole("button", { name: "Recompute totals (2)" })).toBeInTheDocument();
  });

  it("names each question's table and Save button by the question in the grid", async () => {
    renderDialog();
    await userEvent.click(screen.getByRole("radio", { name: "Grade individually (grid)" }));

    expect(screen.getByRole("heading", { level: 3, name: "q1 / 5 pts" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "q1 / 5 pts" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes for q1" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );

    const score = screen.getByLabelText("Score for Alice Adams (alice)");

    await userEvent.clear(score);
    await userEvent.type(score, "3");
    const save = screen.getByRole("button", { name: "Save 1 change for q1" });

    await userEvent.click(save);

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Saved 1 grade for q1.")
    );
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ sid: "alice", score: 3 }));
    expect(save).toHaveFocus();
  });
});

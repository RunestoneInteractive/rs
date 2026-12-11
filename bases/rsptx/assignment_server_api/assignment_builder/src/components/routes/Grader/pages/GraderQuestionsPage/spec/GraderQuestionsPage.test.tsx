import type { GraderQuestionsResponse } from "@store/grader/grader.logic.api";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fireEvent, renderWithMantine, screen, waitFor } from "@/test/renderWithMantine";

import { GraderQuestionsPage } from "../GraderQuestionsPage";

const {
  mockNavigate,
  mockUseGetGraderQuestionsQuery,
  mockUseGetScopedGraderAssignmentsQuery,
  mockUseGetScopedGraderQuestionsQuery,
  mockParams
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockUseGetGraderQuestionsQuery: vi.fn(),
  mockUseGetScopedGraderAssignmentsQuery: vi.fn(),
  mockUseGetScopedGraderQuestionsQuery: vi.fn(),
  mockParams: { assignmentId: "1" }
}));

vi.mock("@store/grader/grader.logic.api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@store/grader/grader.logic.api")>();

  return {
    ...original,
    useGetGraderQuestionsQuery: mockUseGetGraderQuestionsQuery,
    useGetScopedGraderAssignmentsQuery: mockUseGetScopedGraderAssignmentsQuery,
    useGetScopedGraderQuestionsQuery: mockUseGetScopedGraderQuestionsQuery
  };
});

vi.mock("react-router-dom", () => ({
  // No router here: a plain anchor shows where the link goes.
  Link: ({
    to,
    children,
    ...props
  }: { to: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => mockNavigate,
  useParams: () => mockParams
}));

// These own their own queries and dialogs; the page only decides whether to
// show them, which their own specs cover.
vi.mock("../../../components/ThresholdControl", () => ({ ThresholdControl: () => null }));
vi.mock("../../../components/ReleaseGradesControl", () => ({ ReleaseGradesControl: () => null }));
vi.mock("../../../components/RegradeWizard", () => ({ RegradeWizard: () => null }));
vi.mock("../../../components/MultiGradeDialog", () => ({ MultiGradeDialog: () => null }));
vi.mock("../../../components/DeadlineExceptionDialog", () => ({
  DeadlineExceptionDialog: () => null
}));

const makeQuestions = (count: number): GraderQuestionsResponse => ({
  assignment: { id: 1, name: "Quiz 1", points: 10 },
  questions: Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Question ${String(i + 1).padStart(2, "0")}`,
    question_type: "mchoice",
    points: 5,
    answered_count: 10,
    total_attempts: 12,
    correct_count: 7,
    average_score: 3.5
  }))
});

describe("GraderQuestionsPage table pagination", () => {
  beforeEach(() => {
    localStorage.clear();
    mockNavigate.mockReset();
    mockParams.assignmentId = "1";
    // The table view is the one with a pager; cards are the default.
    localStorage.setItem("grader.questionsViewMode", "table");
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "instructor", assignments: [] }
    });
    mockUseGetScopedGraderQuestionsQuery.mockReturnValue({
      data: undefined,
      isLoading: false
    });
    mockUseGetGraderQuestionsQuery.mockReturnValue({
      data: makeQuestions(30),
      isLoading: false
    });
  });

  const storePage = (pageIndex: number, pageSize: number, scope = "1") => {
    localStorage.setItem("grader.questionsTable_pageSize", String(pageSize));
    localStorage.setItem("grader.questionsTable_pageIndex", String(pageIndex));
    localStorage.setItem("grader.questionsTable_scope", scope);
  };

  it("restores the stored page and page size", () => {
    storePage(1, 10);

    renderWithMantine(<GraderQuestionsPage />);

    expect(screen.getByText("Question 11")).toBeInTheDocument();
    expect(screen.queryByText("Question 01")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Rows per page" })).toHaveValue("10");
  });

  it("links each question name to its grading page", () => {
    renderWithMantine(<GraderQuestionsPage />);

    expect(screen.getByRole("link", { name: "Question 01" })).toHaveAttribute(
      "href",
      "/grader/1/questions/1"
    );
  });

  it("announces how many questions the filters leave", () => {
    renderWithMantine(<GraderQuestionsPage />);

    expect(screen.getByRole("status")).toHaveTextContent("30 of 30 questions shown.");
  });

  it("returns focus to the select-all checkbox after clearing the selection", () => {
    renderWithMantine(<GraderQuestionsPage />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Select all questions" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));

    expect(screen.getByRole("checkbox", { name: "Select all questions" })).toHaveFocus();
  });

  it("names the question selection column", () => {
    renderWithMantine(<GraderQuestionsPage />);

    expect(
      screen.getByRole("columnheader", { name: /select all questions.*select questions/i })
    ).toBeInTheDocument();
  });

  it("persists the page and page size when they change", () => {
    renderWithMantine(<GraderQuestionsPage />);

    fireEvent.click(screen.getByRole("button", { name: "2" }));
    expect(localStorage.getItem("grader.questionsTable_pageIndex")).toBe("1");

    fireEvent.click(screen.getByRole("combobox", { name: "Rows per page" }));
    fireEvent.click(screen.getByRole("option", { name: "10" }));

    expect(localStorage.getItem("grader.questionsTable_pageSize")).toBe("10");
    expect(localStorage.getItem("grader.questionsTable_pageIndex")).toBe("0");
  });

  it("starts a different assignment on the first page but keeps the page size", () => {
    storePage(2, 10);

    const { unmount } = renderWithMantine(<GraderQuestionsPage />);

    expect(screen.getByText("Question 21")).toBeInTheDocument();
    unmount();

    mockParams.assignmentId = "2";
    renderWithMantine(<GraderQuestionsPage />);

    expect(screen.getByText("Question 01")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Rows per page" })).toHaveValue("10");
  });

  it("pulls back to the last page when a column filter shrinks the table", () => {
    storePage(2, 10);

    renderWithMantine(<GraderQuestionsPage />);

    expect(screen.getByText("Question 21")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: "Filter by Name" }), {
      target: { value: "Question 0" }
    });

    expect(screen.getByText("Question 01")).toBeInTheDocument();
  });

  it("returns to the assignment list when the assignment belongs to another course", async () => {
    mockUseGetGraderQuestionsQuery.mockReturnValue({
      data: undefined,
      error: { status: 404 },
      isLoading: false
    });

    renderWithMantine(<GraderQuestionsPage />);

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/grader", { replace: true }));
  });

  it("keeps identity-bearing queries closed while the grader role is loading", () => {
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: undefined,
      isLoading: true
    });
    mockUseGetGraderQuestionsQuery.mockReturnValue({
      data: undefined,
      isLoading: false
    });

    renderWithMantine(<GraderQuestionsPage />);

    expect(screen.getByRole("status", { name: "Loading questions" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mockUseGetGraderQuestionsQuery).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ skip: true })
    );
  });

  it("uses anonymous questions and hides instructor-only controls for a delegated grader", () => {
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "delegated_grader", assignments: [] }
    });
    mockUseGetScopedGraderQuestionsQuery.mockReturnValue({
      data: makeQuestions(1),
      isLoading: false
    });

    renderWithMantine(<GraderQuestionsPage />);

    expect(screen.getByText("Question 01")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /regrade/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /grade manually/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /deadline accommodations/i })
    ).not.toBeInTheDocument();
  });
});

describe("GraderQuestionsPage cards", () => {
  beforeEach(() => {
    localStorage.clear();
    mockParams.assignmentId = "1";
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "instructor", assignments: [] }
    });
    mockUseGetGraderQuestionsQuery.mockReturnValue({
      data: makeQuestions(2),
      isLoading: false
    });
  });

  it("describes each card with its type and numbers", () => {
    renderWithMantine(<GraderQuestionsPage />);

    const card = screen.getByRole("button", { name: "Grade Question 01" });

    expect(card).toHaveAccessibleDescription(
      /^Multiple choice 10 students attempted 1\.2 attempts \/ student Average score 3\.5 \/ 5 70% correct$/
    );
  });

  it("hands focus between Select all and Clear selection", () => {
    renderWithMantine(<GraderQuestionsPage />);

    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByRole("button", { name: "Clear selection" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.getByRole("button", { name: "Select all" })).toHaveFocus();
  });
});

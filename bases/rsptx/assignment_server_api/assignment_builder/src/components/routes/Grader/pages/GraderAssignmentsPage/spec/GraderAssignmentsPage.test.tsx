import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fireEvent, renderWithMantine, screen } from "@/test/renderWithMantine";
import { holdSearchAnnouncements, settleSearchAnnouncement } from "@/test/searchAnnouncement";

import { GraderAssignmentsPage } from "../GraderAssignmentsPage";

const { mockUseGetScopedGraderAssignmentsQuery } = vi.hoisted(() => ({
  mockUseGetScopedGraderAssignmentsQuery: vi.fn()
}));

vi.mock("@store/grader/grader.logic.api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@store/grader/grader.logic.api")>();

  return {
    ...original,
    useGetScopedGraderAssignmentsQuery: mockUseGetScopedGraderAssignmentsQuery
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
  useNavigate: () => vi.fn()
}));

const makeAssignments = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Assignment ${String(i + 1).padStart(2, "0")}`,
    description: "",
    duedate: "2026-06-01T10:00:00",
    points: 10,
    released: true,
    blind_grading: false
  }));

describe("GraderAssignmentsPage table pagination", () => {
  beforeEach(() => {
    localStorage.clear();
    // The table view is the one with a pager; cards are the default.
    localStorage.setItem("grader.assignmentsViewMode", "table");
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "instructor", assignments: makeAssignments(30) },
      isLoading: false
    });
  });

  it("restores the stored page and page size", () => {
    localStorage.setItem("grader.assignmentsTable_pageSize", "10");
    localStorage.setItem("grader.assignmentsTable_pageIndex", "1");

    renderWithMantine(<GraderAssignmentsPage />);

    expect(screen.getByText("Assignment 11")).toBeInTheDocument();
    expect(screen.queryByText("Assignment 01")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Rows per page" })).toHaveValue("10");
  });

  it("persists the page and page size when they change", () => {
    renderWithMantine(<GraderAssignmentsPage />);

    fireEvent.click(screen.getByRole("button", { name: "2" }));
    expect(localStorage.getItem("grader.assignmentsTable_pageIndex")).toBe("1");

    fireEvent.click(screen.getByRole("combobox", { name: "Rows per page" }));
    fireEvent.click(screen.getByRole("option", { name: "10" }));

    expect(localStorage.getItem("grader.assignmentsTable_pageSize")).toBe("10");
    expect(localStorage.getItem("grader.assignmentsTable_pageIndex")).toBe("0");
  });

  it("falls back to the last page when the stored page no longer exists", () => {
    localStorage.setItem("grader.assignmentsTable_pageSize", "25");
    localStorage.setItem("grader.assignmentsTable_pageIndex", "4");
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "instructor", assignments: makeAssignments(3) },
      isLoading: false
    });

    renderWithMantine(<GraderAssignmentsPage />);

    expect(screen.getByText("Assignment 01")).toBeInTheDocument();
  });

  it("shows the number of assignments and announces it once filtering pauses", () => {
    holdSearchAnnouncements();
    renderWithMantine(<GraderAssignmentsPage />);

    const status = screen.getByRole("status");

    expect(screen.getByText("30 of 30 assignments shown.")).toBeVisible();
    expect(status).toBeEmptyDOMElement();

    fireEvent.change(screen.getByRole("textbox", { name: "Filter by Name" }), {
      target: { value: "Assignment 01" }
    });

    expect(screen.getByText("1 of 30 assignments shown.")).toBeVisible();

    settleSearchAnnouncement();

    expect(status).toHaveTextContent("1 of 30 assignments shown.");
  });

  it("announces the number of assignments when only the due date filter is set", () => {
    const assignments = makeAssignments(3);

    assignments[2].duedate = "2026-09-01T10:00:00";
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "instructor", assignments },
      isLoading: false
    });
    holdSearchAnnouncements();
    renderWithMantine(<GraderAssignmentsPage />);

    const status = screen.getByRole("status");

    fireEvent.change(screen.getByRole("textbox", { name: "Filter by Due date" }), {
      target: { value: "Aug 1, 2026" }
    });
    settleSearchAnnouncement();

    expect(screen.queryByText("Assignment 01")).not.toBeInTheDocument();
    expect(status).toHaveTextContent("1 of 3 assignments shown.");

    fireEvent.click(screen.getByRole("button", { name: "Clear due date filter" }));
    settleSearchAnnouncement();

    expect(screen.getByText("Assignment 01")).toBeInTheDocument();
    expect(status).toBeEmptyDOMElement();
  });

  it("does not duplicate visible descriptions in title attributes", () => {
    const assignments = makeAssignments(1);

    assignments[0].description = "Visible assignment description";
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "instructor", assignments },
      isLoading: false
    });

    renderWithMantine(<GraderAssignmentsPage />);

    expect(screen.getByText("Visible assignment description")).not.toHaveAttribute("title");
  });

  it("gives the due date filter an accessible name", () => {
    renderWithMantine(<GraderAssignmentsPage />);

    expect(screen.getByRole("textbox", { name: "Filter by Due date" })).toBeInTheDocument();
  });

  it("links each assignment name to its grading page", () => {
    renderWithMantine(<GraderAssignmentsPage />);

    expect(screen.getByRole("link", { name: "Assignment 01" })).toHaveAttribute(
      "href",
      "/grader/1"
    );
  });

  it("explains an empty delegated-grader assignment list without suggesting authoring", () => {
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "delegated_grader", assignments: [] },
      isLoading: false
    });

    renderWithMantine(<GraderAssignmentsPage />);

    expect(screen.getByText("No blind-grading assignments are available.")).toBeInTheDocument();
    expect(screen.queryByText(/create an assignment/i)).not.toBeInTheDocument();
  });
});

describe("GraderAssignmentsPage cards", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("says which date is the due date", () => {
    const assignments = makeAssignments(2);

    assignments[1].duedate = null as unknown as string;
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "instructor", assignments },
      isLoading: false
    });

    renderWithMantine(<GraderAssignmentsPage />);

    expect(
      screen.getByRole("button", { name: /^Assignment 01 Due \w{3} \d+, 2026 / })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Assignment 02 No due date / })).toBeInTheDocument();
  });

  it("names the card grid apart from the Assignments page around it", () => {
    mockUseGetScopedGraderAssignmentsQuery.mockReturnValue({
      data: { role: "instructor", assignments: makeAssignments(1) },
      isLoading: false
    });

    renderWithMantine(<GraderAssignmentsPage />);

    expect(screen.getByRole("region", { name: "Assignment list" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Assignments" })).not.toBeInTheDocument();
  });
});

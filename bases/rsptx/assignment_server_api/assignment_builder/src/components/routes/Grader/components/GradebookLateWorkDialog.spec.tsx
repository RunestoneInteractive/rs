import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithMantine, screen, waitFor } from "@/test/renderWithMantine";

import { GradebookLateWorkDialog } from "./GradebookLateWorkDialog";

const { mockUseGetLateStudentsQuery } = vi.hoisted(() => ({
  mockUseGetLateStudentsQuery: vi.fn()
}));

vi.mock("@store/grader/grader.logic.api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@store/grader/grader.logic.api")>();

  return { ...original, useGetLateStudentsQuery: mockUseGetLateStudentsQuery };
});

const assignment = {
  id: 7,
  name: "Quiz 1",
  points: 10,
  duedate: null,
  released: true,
  kind: "assignment" as const
};

beforeEach(() => {
  vi.clearAllMocks();
  mockUseGetLateStudentsQuery.mockReturnValue({
    data: {
      assignment_id: 7,
      assignment_name: "Quiz 1",
      enforce_due: true,
      students: []
    },
    isFetching: false,
    isError: false
  });
});

describe("GradebookLateWorkDialog", () => {
  it("skips the request while closed", () => {
    renderWithMantine(
      <GradebookLateWorkDialog opened={false} onClose={vi.fn()} assignment={assignment} />
    );

    expect(mockUseGetLateStudentsQuery).toHaveBeenCalledWith(7, { skip: true });
  });

  it("explains when the deadline is not enforced", () => {
    mockUseGetLateStudentsQuery.mockReturnValue({
      data: { assignment_id: 7, assignment_name: "Quiz 1", enforce_due: false, students: [] },
      isFetching: false,
      isError: false
    });
    renderWithMantine(<GradebookLateWorkDialog opened onClose={vi.fn()} assignment={assignment} />);

    expect(screen.getByText(/due date is not enforced/i)).toBeInTheDocument();
  });

  it("links each late student to the student report", () => {
    mockUseGetLateStudentsQuery.mockReturnValue({
      data: {
        assignment_id: 7,
        assignment_name: "Quiz 1",
        enforce_due: true,
        students: [{ username: "ada@example.com", name: "Ada Lovelace" }]
      },
      isFetching: false,
      isError: false
    });
    renderWithMantine(<GradebookLateWorkDialog opened onClose={vi.fn()} assignment={assignment} />);

    expect(screen.getByRole("link", { name: "Ada Lovelace" })).toHaveAttribute(
      "href",
      "/assignment/student/studentreport?id=ada%40example.com"
    );
    expect(screen.getByRole("dialog")).toHaveClass(/gradebookLateWorkModalContent/);
  });

  it("names its close button, which gets focus when it opens", () => {
    renderWithMantine(<GradebookLateWorkDialog opened onClose={vi.fn()} assignment={assignment} />);

    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("returns focus to the button that opened it, the first time too", async () => {
    const Harness = ({ opened }: { opened: boolean }) => (
      <>
        <button>Late work</button>
        <GradebookLateWorkDialog
          opened={opened}
          onClose={vi.fn()}
          assignment={opened ? assignment : null}
        />
      </>
    );
    const { rerender } = renderWithMantine(<Harness opened={false} />);
    const opener = screen.getByRole("button", { name: "Late work" });

    opener.focus();
    rerender(<Harness opened />);
    await waitFor(() => expect(opener).not.toHaveFocus());

    rerender(<Harness opened={false} />);
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("reports a failed request", () => {
    mockUseGetLateStudentsQuery.mockReturnValue({
      data: undefined,
      isFetching: false,
      isError: true
    });
    renderWithMantine(<GradebookLateWorkDialog opened onClose={vi.fn()} assignment={assignment} />);

    expect(screen.getByText(/Could not load late work/)).toBeInTheDocument();
  });
});

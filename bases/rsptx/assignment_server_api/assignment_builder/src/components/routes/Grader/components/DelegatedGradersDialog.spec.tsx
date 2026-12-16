import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithMantine, screen } from "@/test/renderWithMantine";

import { DelegatedGradersDialog } from "./DelegatedGradersDialog";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  grant: vi.fn(),
  revoke: vi.fn()
}));

vi.mock("@store/grader/grader.logic.api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@store/grader/grader.logic.api")>();

  return {
    ...original,
    useGetDelegatedGradersQuery: mocks.get,
    useGrantDelegatedGraderMutation: () => [mocks.grant, { isLoading: false }],
    useRevokeDelegatedGraderMutation: () => [mocks.revoke, { isLoading: false }]
  };
});

describe("DelegatedGradersDialog", () => {
  beforeEach(() => {
    mocks.get.mockReturnValue({
      data: {
        graders: [{ id: 2, username: "ta", first_name: "Teaching", last_name: "Assistant" }],
        eligible_students: [{ id: 3, username: "alice", first_name: "Alice", last_name: "Able" }]
      },
      isLoading: false,
      isError: false
    });
  });

  it("shows current graders and the course-member picker", () => {
    renderWithMantine(<DelegatedGradersDialog opened onClose={() => {}} />);

    expect(screen.getByRole("dialog", { name: "Manage delegated graders" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Close delegated graders dialog" })).toBeVisible();
    expect(screen.getByText("Teaching Assistant (ta)")).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Course member" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Remove" })).toBeVisible();
  });

  it("does not load identity-bearing roster data while closed", () => {
    renderWithMantine(<DelegatedGradersDialog opened={false} onClose={() => {}} />);

    expect(mocks.get).toHaveBeenCalledWith(undefined, { skip: true });
    expect(screen.queryByText("Teaching Assistant (ta)")).not.toBeInTheDocument();
  });
});

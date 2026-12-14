import userEvent from "@testing-library/user-event";

import { renderWithMantine, screen } from "@/test/renderWithMantine";

import { useFocusAfterRemoval } from "./useFocusAfterRemoval";

const Harness = ({ rows }: { rows: { id: number }[] }) => {
  const { selectAllRef, headingRef, focusAfterRemoving } = useFocusAfterRemoval(rows);

  return (
    <>
      <h2 ref={headingRef} tabIndex={-1}>
        Exercises
      </h2>
      <input ref={selectAllRef} type="checkbox" aria-label="Select all rows" />
      <button type="button" onClick={() => focusAfterRemoving([2])}>
        Remove
      </button>
      <button type="button" onClick={() => focusAfterRemoving(null)}>
        Fail
      </button>
    </>
  );
};

describe("useFocusAfterRemoval", () => {
  it("focuses Select all once the removed rows are gone and others remain", async () => {
    const { rerender } = renderWithMantine(<Harness rows={[{ id: 1 }, { id: 2 }]} />);

    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    rerender(<Harness rows={[{ id: 1 }, { id: 2 }]} />);

    expect(screen.getByRole("button", { name: "Remove" })).toHaveFocus();

    rerender(<Harness rows={[{ id: 1 }]} />);

    expect(screen.getByRole("checkbox", { name: "Select all rows" })).toHaveFocus();
  });

  it("focuses the heading once the table is empty", async () => {
    const { rerender } = renderWithMantine(<Harness rows={[{ id: 2 }]} />);

    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    rerender(<Harness rows={[]} />);

    expect(screen.getByRole("heading", { name: "Exercises" })).toHaveFocus();
  });

  it("leaves focus alone after a removal that failed", async () => {
    const { rerender } = renderWithMantine(<Harness rows={[{ id: 1 }, { id: 2 }]} />);

    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Fail" }));
    rerender(<Harness rows={[{ id: 1 }]} />);

    expect(screen.getByRole("button", { name: "Fail" })).toHaveFocus();
  });
});

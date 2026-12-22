import userEvent from "@testing-library/user-event";

import { fireEvent, renderWithMantine, screen } from "@/test/renderWithMantine";

import { BulkActionsBar } from "./BulkActionsBar";

const renderBar = () =>
  renderWithMantine(
    <BulkActionsBar
      selectedCount={2}
      onVisibilityApply={vi.fn()}
      onEnforceDueApply={vi.fn()}
      onDelete={vi.fn()}
      onClear={vi.fn()}
    />
  );

// Focus, then click, as a pointer would: the calendar opens on both.
const openCalendar = (name: string) => {
  const input = screen.getByRole("textbox", { name });

  input.focus();
  fireEvent.click(input);
};

describe("BulkActionsBar", () => {
  it("saves nothing until Apply, then saves the chosen option", async () => {
    const user = userEvent.setup();
    const onVisibilityApply = vi.fn();

    renderWithMantine(
      <BulkActionsBar
        selectedCount={2}
        onVisibilityApply={onVisibilityApply}
        onEnforceDueApply={vi.fn()}
        onDelete={vi.fn()}
        onClear={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Visibility" }));
    await user.click(screen.getByRole("radio", { name: "Hidden" }));
    expect(onVisibilityApply).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(onVisibilityApply).toHaveBeenCalledWith({
      visible: false,
      visible_on: null,
      hidden_on: null
    });
  });

  it("leaves the popover and its unapplied choice open on Escape from a calendar", async () => {
    const user = userEvent.setup();

    renderBar();

    await user.click(screen.getByRole("button", { name: "Visibility" }));
    await user.click(screen.getByRole("radio", { name: "Hidden on…" }));
    openCalendar("Hidden on date");
    expect(document.querySelector(".react-datepicker")).toBeInTheDocument();

    // The calendar closes itself on Escape; jsdom doesn't run that part.
    await user.keyboard("{Escape}");

    expect(
      screen.getByRole("radiogroup", { name: "Set visibility for 2 selected" })
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Hidden on…" })).toBeChecked();
  });
});

import userEvent from "@testing-library/user-event";

import { fireEvent, renderWithMantine, screen, waitFor } from "@/test/renderWithMantine";
import { Assignment } from "@/types/assignment";

import { VisibilityDropdown } from "./VisibilityDropdown";

const assignment = {
  id: 1,
  name: "Scheduled assignment",
  visible: true,
  visible_on: null,
  hidden_on: null
} as Assignment;

const TRIGGER_NAME = "Visible. Change visibility of Scheduled assignment";

// Focus, then click, as a pointer would: the calendar opens on both.
const openCalendar = (name: string) => {
  const input = screen.getByRole("textbox", { name });

  input.focus();
  fireEvent.click(input);
};

describe("VisibilityDropdown", () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);
  });

  afterEach(() => {
    root.remove();
  });

  it("keeps the visibility menu open while selecting a date from the portaled calendar", async () => {
    const onChange = vi.fn();

    renderWithMantine(<VisibilityDropdown assignment={assignment} onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: TRIGGER_NAME }));
    fireEvent.click(screen.getByRole("radio", { name: "Hidden on…" }));
    fireEvent.click(screen.getByRole("textbox", { name: "Hidden on date" }));

    const calendar = root.querySelector(".react-datepicker");

    expect(calendar).toBeInTheDocument();

    const availableDay = calendar?.querySelector<HTMLElement>(
      ".react-datepicker__day:not(.react-datepicker__day--outside-month):not(.react-datepicker__day--selected)"
    );

    expect(availableDay).toBeTruthy();
    fireEvent.mouseDown(availableDay!);
    fireEvent.click(availableDay!);

    expect(screen.getByRole("radiogroup", { name: "Visibility status" })).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(
      assignment,
      expect.objectContaining({ visible: true, visible_on: null, hidden_on: expect.any(String) })
    );
  });

  it("moves focus from a scheduled visibility option to its date field", async () => {
    const user = userEvent.setup();

    renderWithMantine(<VisibilityDropdown assignment={assignment} onChange={vi.fn()} />);

    const trigger = screen.getByRole("button", { name: TRIGGER_NAME });

    trigger.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByRole("radio", { name: "Visible" })).toHaveFocus());

    const hiddenOnOption = screen.getByRole("radio", { name: "Hidden on…" });

    await user.click(hiddenOnOption);
    hiddenOnOption.focus();
    await user.tab();

    const dateInput = screen.getByRole("textbox", { name: "Hidden on date" });

    expect(dateInput).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(root.querySelector(".react-datepicker")).toBeInTheDocument();
  });

  it("moves focus through both date fields for a visibility period", async () => {
    const user = userEvent.setup();

    renderWithMantine(<VisibilityDropdown assignment={assignment} onChange={vi.fn()} />);

    const trigger = screen.getByRole("button", { name: TRIGGER_NAME });

    trigger.focus();
    await user.keyboard("{Enter}");

    const periodOption = screen.getByRole("radio", { name: "Visible during period" });

    await user.click(periodOption);
    periodOption.focus();
    await user.tab();
    expect(screen.getByRole("textbox", { name: "Visible from date" })).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("textbox", { name: "Visible until date" })).toHaveFocus();
  });

  it("closes the visibility menu with Escape and returns focus to its trigger", async () => {
    const user = userEvent.setup();

    renderWithMantine(<VisibilityDropdown assignment={assignment} onChange={vi.fn()} />);

    const trigger = screen.getByRole("button", { name: TRIGGER_NAME });

    trigger.focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByText("Visibility status")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("saves nothing while the arrow keys move between options", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    renderWithMantine(<VisibilityDropdown assignment={assignment} onChange={onChange} />);

    screen.getByRole("button", { name: TRIGGER_NAME }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByRole("radio", { name: "Visible" })).toHaveFocus());
    await user.keyboard("{ArrowUp}");

    expect(screen.getByRole("radio", { name: "Hidden" })).toBeChecked();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("saves the chosen option once with Apply and returns focus to its trigger", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    renderWithMantine(<VisibilityDropdown assignment={assignment} onChange={onChange} />);

    const trigger = screen.getByRole("button", { name: TRIGGER_NAME });

    await user.click(trigger);
    await user.click(screen.getByRole("radio", { name: "Hidden" }));
    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(assignment, {
      visible: false,
      visible_on: null,
      hidden_on: null
    });
    // Closing other than by Escape, the popover returns focus after a moment.
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("drops an unapplied choice when the popover closes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    renderWithMantine(<VisibilityDropdown assignment={assignment} onChange={onChange} />);

    const trigger = screen.getByRole("button", { name: TRIGGER_NAME });

    await user.click(trigger);
    await user.click(screen.getByRole("radio", { name: "Hidden" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText("Visibility status")).not.toBeInTheDocument());

    await user.click(trigger);

    expect(screen.getByRole("radio", { name: "Visible" })).toBeChecked();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("saves nothing when Apply leaves the visibility unchanged", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    renderWithMantine(<VisibilityDropdown assignment={assignment} onChange={onChange} />);

    await user.click(screen.getByRole("button", { name: TRIGGER_NAME }));
    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(onChange).not.toHaveBeenCalled();
  });

  it("leaves the popover and its unapplied choice open on Escape from a calendar", async () => {
    const user = userEvent.setup();

    renderWithMantine(<VisibilityDropdown assignment={assignment} onChange={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: TRIGGER_NAME }));
    await user.click(screen.getByRole("radio", { name: "Hidden on…" }));
    openCalendar("Hidden on date");
    expect(root.querySelector(".react-datepicker")).toBeInTheDocument();

    // The calendar closes itself on Escape; jsdom doesn't run that part.
    await user.keyboard("{Escape}");

    expect(screen.getByRole("radiogroup", { name: "Visibility status" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Hidden on…" })).toBeChecked();
  });
});

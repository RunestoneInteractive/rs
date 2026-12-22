import userEvent from "@testing-library/user-event";
import axe from "axe-core";

import { renderWithMantine, screen, waitFor } from "@/test/renderWithMantine";

import { MultiSelect, Select } from "./Pickers";

const data = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" }
];

const ariaViolations = async (container: HTMLElement) => {
  const { violations } = await axe.run(container, {
    runOnly: ["aria-required-attr", "aria-allowed-attr", "aria-valid-attr-value"]
  });

  return violations.map(({ id }) => id);
};

describe.each([
  [
    "Select",
    (props: { onDropdownClose?: () => void }) => (
      <Select label="Assignment" data={data} searchable {...props} />
    )
  ],
  [
    "MultiSelect",
    (props: { onDropdownClose?: () => void }) => (
      <MultiSelect label="Assignment" data={data} searchable {...props} />
    )
  ]
])("%s", (_name, renderPicker) => {
  it("is a combobox that says whether its list is open", async () => {
    const onDropdownClose = vi.fn();
    const { container } = renderWithMantine(
      <>
        {renderPicker({ onDropdownClose })}
        <button type="button">Elsewhere</button>
      </>
    );
    const field = screen.getByRole("combobox", { name: "Assignment" });

    expect(field).toHaveAttribute("aria-expanded", "false");
    expect(await ariaViolations(container)).toEqual([]);

    await userEvent.click(field);
    await waitFor(() => expect(field).toHaveAttribute("aria-expanded", "true"));
    expect(await ariaViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(field).toHaveAttribute("aria-expanded", "false");
    expect(onDropdownClose).toHaveBeenCalled();
  });
});

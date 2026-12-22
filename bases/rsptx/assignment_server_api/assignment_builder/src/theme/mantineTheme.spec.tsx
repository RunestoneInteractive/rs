import { TagsInput } from "@mantine/core";
import userEvent from "@testing-library/user-event";

import { MultiSelect, Select } from "@/components/ui/Pickers";
import { renderWithMantine, screen } from "@/test/renderWithMantine";

import { pickerClearButtonProps } from "./mantineTheme";

const data = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" }
];

// A TagsInput moves focus to its field itself when cleared, even by a click.
describe.each([
  [
    "Select",
    () => <Select label="Picker" data={data} defaultValue="a" searchable clearable />,
    "combobox",
    "Elsewhere"
  ],
  [
    "MultiSelect",
    () => <MultiSelect label="Picker" data={data} defaultValue={["a"]} searchable clearable />,
    "combobox",
    "Elsewhere"
  ],
  [
    "TagsInput",
    () => <TagsInput label="Picker" defaultValue={["alpha"]} clearable />,
    "textbox",
    "Picker"
  ]
])("the clear button of a %s", (_name, renderPicker, fieldRole, focusedAfterClick) => {
  const field = () => screen.getByRole(fieldRole, { name: "Picker" });

  it("can be reached from the keyboard, and returns focus to the field", async () => {
    renderWithMantine(renderPicker());
    const clear = screen.getByRole("button", { name: "Clear selection" });

    expect(clear).not.toHaveAttribute("tabindex", "-1");
    expect(clear).not.toHaveAttribute("aria-hidden");

    clear.focus();
    await userEvent.keyboard("{Enter}");

    expect(screen.queryByRole("button", { name: "Clear selection" })).not.toBeInTheDocument();
    expect(field()).toHaveFocus();
  });

  it("leaves focus where the picker leaves it when clicked", async () => {
    renderWithMantine(
      <>
        <button type="button">Elsewhere</button>
        {renderPicker()}
      </>
    );
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });

    elsewhere.focus();
    await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));

    expect(screen.queryByRole("button", { name: "Clear selection" })).not.toBeInTheDocument();
    expect(focusedAfterClick === "Elsewhere" ? elsewhere : field()).toHaveFocus();
  });
});

it("takes a more specific name for the clear button from a field", () => {
  renderWithMantine(
    <Select
      label="Assignment"
      data={data}
      defaultValue="a"
      clearable
      clearButtonProps={pickerClearButtonProps("Clear assignment")}
    />
  );

  expect(screen.getByRole("button", { name: "Clear assignment" })).not.toHaveAttribute(
    "tabindex",
    "-1"
  );
});

import { renderWithMantine, screen } from "@/test/renderWithMantine";

import { Note } from "./Note";

describe("Note", () => {
  it("shows its text without an alert role, so it isn't announced on appearing", () => {
    renderWithMantine(<Note color="yellow">Heads up</Note>);

    expect(screen.getByText("Heads up")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("takes the light tint of its color", () => {
    renderWithMantine(<Note color="green">Saved</Note>);

    expect(screen.getByText("Saved").getAttribute("style")).toContain(
      "var(--mantine-color-green-light)"
    );
  });
});

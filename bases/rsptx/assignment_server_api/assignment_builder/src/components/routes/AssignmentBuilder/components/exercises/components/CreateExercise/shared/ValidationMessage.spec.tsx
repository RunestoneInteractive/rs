import { render, screen } from "@testing-library/react";

import { ValidationMessage } from "./ValidationMessage";

describe("ValidationMessage", () => {
  it("renders nothing when there are no errors", () => {
    const { container } = render(<ValidationMessage errors={[]} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("lists every error, without being a live region that interrupts typing", () => {
    render(<ValidationMessage errors={["First problem", "Second problem"]} />);

    const items = screen.getAllByRole("listitem");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(items.map((item) => item.textContent)).toEqual(["First problem", "Second problem"]);
  });
});

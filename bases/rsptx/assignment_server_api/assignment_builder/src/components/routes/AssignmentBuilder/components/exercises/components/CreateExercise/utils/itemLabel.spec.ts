import { itemLabel } from "./itemLabel";

describe("itemLabel", () => {
  it("names an empty item by its number", () => {
    expect(itemLabel("option", 1, "<p></p>")).toBe("option 2");
    expect(itemLabel("line", 0)).toBe("line 1");
  });

  it("adds the start of the item's text", () => {
    expect(itemLabel("option", 0, "<p>Paris</p>")).toBe("option 1, “Paris”");
  });

  it("shortens long text", () => {
    const label = itemLabel("block", 2, `<p>${"x".repeat(60)}</p>`);

    expect(label).toBe(`block 3, “${"x".repeat(40)}…”`);
  });
});

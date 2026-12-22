import { reorderShownRows } from "./reorderShownRows";

describe("reorderShownRows", () => {
  it("keeps the rows that aren't shown in their places", () => {
    // Rows 2 and 4 are shown, and 4 moves above 2.
    expect(reorderShownRows([1, 2, 3, 4, 5], [4, 2])).toEqual([1, 4, 3, 2, 5]);
  });

  it("is the new order itself when every row is shown", () => {
    expect(reorderShownRows([1, 2, 3], [3, 1, 2])).toEqual([3, 1, 2]);
  });
});

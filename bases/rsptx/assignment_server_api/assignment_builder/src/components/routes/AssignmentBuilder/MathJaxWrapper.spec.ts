import { mathJaxConfig } from "./MathJaxWrapper";

// Issue #1155: math is delimited with \( ... \) to match PreTeXt. A bare `$` must not start
// math in the builder previews, or prices such as "$5 and $10" are typeset as math (#1517).
describe("mathJaxConfig", () => {
  it("uses \\( \\) as the only inline math delimiter", () => {
    expect(mathJaxConfig.tex.inlineMath).toEqual([["\\(", "\\)"]]);
  });

  it("does not treat a single $ as a math delimiter", () => {
    const delimiters = [...mathJaxConfig.tex.inlineMath, ...mathJaxConfig.tex.displayMath];

    expect(delimiters).not.toContainEqual(["$", "$"]);
  });

  it("keeps \\[ \\] and $$ $$ display math", () => {
    expect(mathJaxConfig.tex.displayMath).toEqual([
      ["\\[", "\\]"],
      ["$$", "$$"]
    ]);
  });

  it("still lets \\$ produce a literal dollar sign", () => {
    expect(mathJaxConfig.tex.processEscapes).toBe(true);
  });
});

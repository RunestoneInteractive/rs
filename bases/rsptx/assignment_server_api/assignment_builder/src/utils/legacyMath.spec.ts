import { normalizeLegacyInlineMath } from "./legacyMath";

describe("normalizeLegacyInlineMath", () => {
  it("rewrites a pre-Feb-2026 dollar-delimited inline math span from data-latex", () => {
    const html =
      '<p>Let <span data-type="inlineMath" data-latex="x^2" data-evaluate="no" data-display="no">$x^2$</span> be</p>';

    expect(normalizeLegacyInlineMath(html)).toBe(
      '<p>Let <span data-type="inlineMath" data-latex="x^2" data-evaluate="no" data-display="no">\\(x^2\\)</span> be</p>'
    );
  });

  it("uses data-latex, so latex containing special characters survives", () => {
    const html =
      '<span data-type="inlineMath" data-latex="a &lt; b \\\\ c">$a &lt; b \\\\ c$</span>';
    const out = document.createElement("div");

    out.innerHTML = normalizeLegacyInlineMath(html);

    expect(out.textContent).toBe("\\(a < b \\\\ c\\)");
  });

  it("leaves spans that already use \\( \\) alone", () => {
    const html = '<span data-type="inlineMath" data-latex="x^2">\\(x^2\\)</span>';

    expect(normalizeLegacyInlineMath(html)).toBe(html);
  });

  it("leaves display math ($$ $$) alone", () => {
    const html = '<span data-type="inlineMath" data-latex="y" data-display="yes">$$y$$</span>';

    expect(normalizeLegacyInlineMath(html)).toBe(html);
  });

  it("does not touch plain dollar amounts or html without math spans", () => {
    const html = "<p>Tickets cost $5 and $10 each.</p>";

    expect(normalizeLegacyInlineMath(html)).toBe(html);
  });

  it("does not touch dollar text outside a math span", () => {
    const html = '<p>costs $5 and $10</p><span data-type="inlineMath" data-latex="z">$z$</span>';

    expect(normalizeLegacyInlineMath(html)).toBe(
      '<p>costs $5 and $10</p><span data-type="inlineMath" data-latex="z">\\(z\\)</span>'
    );
  });

  it("returns empty input unchanged", () => {
    expect(normalizeLegacyInlineMath("")).toBe("");
  });
});

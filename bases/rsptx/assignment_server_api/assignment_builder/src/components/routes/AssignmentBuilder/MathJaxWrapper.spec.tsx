import { cleanup, render } from "@testing-library/react";
import { MathJax } from "better-react-mathjax";
import { afterEach } from "vitest";

import { MathJaxWrapper, mathJaxConfig } from "./MathJaxWrapper";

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

// Issue #1333: Runestone's static_assets_min.html already configures and loads MathJax with
// ignoreHtmlClass="tex2jax_ignore|ignore-math". better-react-mathjax ignores window.MathJax
// on mount, overwrites it with its own config (which did not set ignoreHtmlClass) and
// appends a second CDN script, so tex2jax_ignore stops being honored for the rest of the
// page's life.
describe("MathJaxWrapper — issue #1333 double-load guard", () => {
  const mathjaxScriptSelector = 'script[src*="mathjax"], script[src*="MathJax"]';

  afterEach(() => {
    cleanup();
    for (const node of Array.from(document.head.querySelectorAll(mathjaxScriptSelector))) {
      node.remove();
    }
    delete (window as { MathJax?: unknown }).MathJax;
  });

  it("preserves ignoreHtmlClass in the builder config so standalone builds stay honored", () => {
    expect(mathJaxConfig.options.ignoreHtmlClass).toBe("tex2jax_ignore|ignore-math");
  });

  it("does not inject a second MathJax script when window.MathJax is preloaded by Runestone", () => {
    const preloaded = {
      tex: { inlineMath: [["\\(", "\\)"]] },
      options: {
        ignoreHtmlClass: "tex2jax_ignore|ignore-math",
        processHtmlClass: "process-math"
      },
      startup: { promise: Promise.resolve() },
      typesetPromise: () => Promise.resolve(),
      typesetClear: () => undefined
    };

    (window as unknown as { MathJax: typeof preloaded }).MathJax = preloaded;

    render(
      <MathJaxWrapper>
        <MathJax>{"\\( x \\)"}</MathJax>
      </MathJaxWrapper>
    );

    const injected = document.head.querySelectorAll(mathjaxScriptSelector);

    expect(injected.length).toBe(0);

    // window.MathJax is still Runestone's live instance, not a plain config literal.
    expect((window as unknown as { MathJax: typeof preloaded }).MathJax).toBe(preloaded);
    expect(
      (window as unknown as { MathJax: typeof preloaded }).MathJax.options.ignoreHtmlClass
    ).toBe("tex2jax_ignore|ignore-math");
  });

  it("falls back to MathJaxContext (and renders MathJax children) when no window.MathJax is preloaded", () => {
    delete (window as { MathJax?: unknown }).MathJax;

    const { container } = render(
      <MathJaxWrapper>
        <MathJax>{"\\( x \\)"}</MathJax>
      </MathJaxWrapper>
    );

    // MathJax children render as a <span>, even before the CDN script resolves.
    expect(container.querySelector("span")).not.toBeNull();

    // better-react-mathjax appends one script; the point of #1333 is that there is not
    // a second one layered on top of Runestone's preload.
    const scripts = document.head.querySelectorAll(mathjaxScriptSelector);

    expect(scripts.length).toBeLessThanOrEqual(1);
  });
});

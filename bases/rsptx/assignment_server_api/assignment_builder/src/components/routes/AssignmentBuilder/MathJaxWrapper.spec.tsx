import { cleanup, render } from "@testing-library/react";
import { MathJax, MathJaxBaseContext, MathJaxSubscriberProps } from "better-react-mathjax";
import { useContext, useEffect } from "react";
import { afterEach, vi } from "vitest";

import { MathJaxWrapper, mathJaxConfig } from "./MathJaxWrapper";
import { mathJaxMacros } from "./mathMacros";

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
    vi.useRealTimers();
    for (const node of Array.from(document.head.querySelectorAll(mathjaxScriptSelector))) {
      node.remove();
    }
    delete (window as { MathJax?: unknown }).MathJax;
    delete (window as { runestoneMathReady?: unknown }).runestoneMathReady;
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

  it("merges builder macros and boldsymbol/color packages into a pre-load window.MathJax config without overwriting host settings", () => {
    const preBootConfig = {
      tex: {
        inlineMath: [["\\(", "\\)"]],
        packages: { "[+]": ["base", "ams", "newcommand", "knowl"] },
        macros: {
          R: "\\mathbf{R}"
        }
      },
      loader: {
        load: ["[tex]/extpfeil", "[tex]/newcommand"]
      },
      options: {
        ignoreHtmlClass: "tex2jax_ignore|ignore-math",
        processHtmlClass: "process-math"
      }
    };

    (window as unknown as { MathJax: typeof preBootConfig }).MathJax = preBootConfig;
    (window as unknown as { runestoneMathReady: Promise<unknown> }).runestoneMathReady =
      new Promise(() => undefined);

    render(
      <MathJaxWrapper>
        <span>builder</span>
      </MathJaxWrapper>
    );

    expect(preBootConfig.options.ignoreHtmlClass).toBe("tex2jax_ignore|ignore-math");
    expect(preBootConfig.tex.macros).toMatchObject({
      ...mathJaxMacros,
      // Host-defined macro takes precedence over builder defaults.
      R: "\\mathbf{R}"
    });
    expect(preBootConfig.tex.packages["[+]"]).toEqual(
      expect.arrayContaining(["base", "ams", "newcommand", "knowl", "boldsymbol", "color"])
    );
    expect(preBootConfig.loader.load).toEqual(
      expect.arrayContaining([
        "[tex]/extpfeil",
        "[tex]/newcommand",
        "[tex]/boldsymbol",
        "[tex]/color"
      ])
    );
  });

  it("registers builder macros on an already-initialized MathJax instance and loads missing packages", async () => {
    const registerConfigMacros = vi.fn();
    const loadExtensions = vi.fn(() => Promise.resolve());
    const liveMacros: Record<string, string> = {};
    const texJax = {
      name: "TeX",
      parseOptions: {
        options: {
          macros: liveMacros,
          packages: ["base", "ams", "configmacros", "autoload"]
        }
      }
    };
    const configMacrosCfg = { config: registerConfigMacros };
    const preloaded = {
      config: { tex: {} as { macros?: Record<string, string> } },
      loader: { load: loadExtensions },
      startup: {
        promise: Promise.resolve(),
        document: { inputJax: [texJax] }
      },
      typesetPromise: () => Promise.resolve(),
      typesetClear: () => undefined,
      _: {
        input: {
          tex: {
            configmacros: {
              ConfigMacrosConfiguration: {
                ConfigMacrosConfiguration: configMacrosCfg
              }
            }
          }
        }
      }
    };

    (window as unknown as { MathJax: typeof preloaded }).MathJax = preloaded;

    let ctxValue: MathJaxSubscriberProps | undefined;
    const ContextCapture = () => {
      ctxValue = useContext(MathJaxBaseContext);
      return null;
    };

    render(
      <MathJaxWrapper>
        <ContextCapture />
      </MathJaxWrapper>
    );

    await ctxValue?.promise;

    expect(liveMacros).toMatchObject(mathJaxMacros);
    expect(preloaded.config.tex.macros).toMatchObject(mathJaxMacros);
    expect(registerConfigMacros).toHaveBeenCalledTimes(1);
    expect(registerConfigMacros).toHaveBeenCalledWith(configMacrosCfg, texJax);
    expect(loadExtensions).toHaveBeenCalledWith("[tex]/boldsymbol", "[tex]/color");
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

  it("does not remount children on re-render in standalone mode after MathJaxContext sets window.MathJax", () => {
    delete (window as { MathJax?: unknown }).MathJax;

    const mounts = vi.fn();
    const unmounts = vi.fn();
    const Probe = ({ label }: { label: string }) => {
      useEffect(() => {
        mounts();
        return () => {
          unmounts();
        };
      }, []);
      return <div data-testid="probe">{label}</div>;
    };

    const { rerender } = render(
      <MathJaxWrapper>
        <Probe label="first" />
      </MathJaxWrapper>
    );

    // Simulate MathJaxContext populating window.MathJax during standalone startup.
    (window as unknown as { MathJax: object }).MathJax = { ...mathJaxConfig };

    rerender(
      <MathJaxWrapper>
        <Probe label="second" />
      </MathJaxWrapper>
    );

    expect(mounts).toHaveBeenCalledTimes(1);
    expect(unmounts).toHaveBeenCalledTimes(0);
  });

  it("rejects promptly without polling when runestoneMathReady resolves to null on CDN failure", async () => {
    vi.useFakeTimers();

    (window as unknown as { MathJax: object }).MathJax = {
      tex: { inlineMath: [["\\(", "\\)"]] }
    };
    (window as unknown as { runestoneMathReady: Promise<null> }).runestoneMathReady =
      Promise.resolve(null);

    let ctxValue: MathJaxSubscriberProps | undefined;
    const ContextCapture = () => {
      ctxValue = useContext(MathJaxBaseContext);
      return null;
    };

    render(
      <MathJaxWrapper>
        <ContextCapture />
      </MathJaxWrapper>
    );

    expect(vi.getTimerCount()).toBe(0);
    await expect(ctxValue?.promise).rejects.toThrow("Preloaded MathJax failed to initialize");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops fallback polling and rejects if preloaded MathJax never initializes", async () => {
    vi.useFakeTimers();

    (window as unknown as { MathJax: object }).MathJax = {
      tex: { inlineMath: [["\\(", "\\)"]] }
    };
    delete (window as { runestoneMathReady?: unknown }).runestoneMathReady;

    let ctxValue: MathJaxSubscriberProps | undefined;
    const ContextCapture = () => {
      ctxValue = useContext(MathJaxBaseContext);
      return null;
    };

    render(
      <MathJaxWrapper>
        <ContextCapture />
      </MathJaxWrapper>
    );

    const assertion = expect(ctxValue?.promise).rejects.toThrow(
      "Timed out waiting for preloaded MathJax to initialize"
    );

    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });
});

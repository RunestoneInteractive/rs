import { MathJaxBaseContext, MathJaxContext, MathJaxSubscriberProps } from "better-react-mathjax";
import { ReactNode, useRef } from "react";

import { mathJaxMacros } from "./mathMacros";

interface MathJaxWrapperProps {
  children: ReactNode;
}

// Match the CDN Runestone uses in components/rsptx/templates/common/static_assets_min.html
// so a standalone build hits the same cached copy of MathJax 3.
const RUNESTONE_MATHJAX_SRC = "https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js";

export const mathJaxConfig = {
  loader: {
    load: ["output/chtml", "[tex]/ams", "[tex]/newcommand", "[tex]/boldsymbol"]
  },
  tex: {
    inlineMath: [["\\(", "\\)"]],
    displayMath: [
      ["\\[", "\\]"],
      ["$$", "$$"]
    ],
    processEscapes: true,
    packages: {
      "[+]": ["ams", "newcommand", "boldsymbol", "extpfeil", "amscd", "color"]
    },
    macros: mathJaxMacros
  },
  chtml: {
    matchFontHeight: true,
    scale: 1.1,
    minScale: 0.5
  },
  svg: {
    fontCache: "global",
    scale: 1.1,
    minScale: 0.5,
    mtextInheritFont: true,
    merrorInheritFont: true,
    mathmlSpacing: true,
    skipAttributes: {},
    exFactor: 0.5,
    displayAlign: "center",
    displayIndent: "0"
  },
  startup: {
    typeset: false
  },
  options: {
    // Preserve the Runestone-owned ignoreHtmlClass. In production the host
    // page's static_assets_min.html already sets this on window.MathJax, and
    // the preloaded-MathJax branch below keeps that config untouched. The copy
    // here covers the standalone Vite dev server and tests, where this config
    // becomes the active window.MathJax config.
    ignoreHtmlClass: "tex2jax_ignore|ignore-math",
    processHtmlClass: "katex",
    enableMenu: true,
    menuOptions: {
      settings: {
        zoom: "Click",
        zscale: "200%"
      }
    },
    skipHtmlTags: [
      "script",
      "noscript",
      "style",
      "textarea",
      "pre",
      "code",
      "annotation",
      "annotation-xml"
    ]
  }
};

const hasPreloadedMathJax = (): boolean =>
  typeof window !== "undefined" &&
  typeof (window as { MathJax?: unknown }).MathJax === "object" &&
  (window as { MathJax?: unknown }).MathJax !== null;

const buildPreloadedContextValue = (): MathJaxSubscriberProps => {
  const resolved = new Promise<unknown>((resolve) => {
    const poll = () => {
      const mj = (
        window as {
          MathJax?: { typesetPromise?: unknown; startup?: { promise?: Promise<unknown> } };
        }
      ).MathJax;

      if (mj && typeof mj.typesetPromise === "function") {
        resolve(mj);
        return;
      }
      if (mj?.startup?.promise && typeof mj.startup.promise.then === "function") {
        mj.startup.promise.then(() => resolve((window as { MathJax?: unknown }).MathJax));
        return;
      }
      setTimeout(poll, 50);
    };

    poll();
  });
  // better-react-mathjax's MathJaxSubscriberProps is a discriminated union over
  // `version: 2 | 3`; TS refuses to narrow to the v3 branch purely from the
  // object literal, so cast through unknown.

  return {
    version: 3,
    promise: resolved,
    renderMode: "post"
  } as unknown as MathJaxSubscriberProps;
};

export const MathJaxWrapper: React.FC<MathJaxWrapperProps> = ({ children }) => {
  // Cache the context value across re-renders so children keep the same promise.
  const preloadedValue = useRef<MathJaxSubscriberProps | null>(null);

  if (preloadedValue.current === null && hasPreloadedMathJax()) {
    preloadedValue.current = buildPreloadedContextValue();
  }

  if (preloadedValue.current) {
    // Runestone's static_assets_min.html already owns window.MathJax (with the
    // ignoreHtmlClass we rely on). Reuse that live instance instead of letting
    // MathJaxContext inject a second CDN copy and replace window.MathJax with
    // this plain config object. See issue #1333.
    return (
      <MathJaxBaseContext.Provider value={preloadedValue.current}>
        {children}
      </MathJaxBaseContext.Provider>
    );
  }

  return (
    <MathJaxContext src={RUNESTONE_MATHJAX_SRC} config={mathJaxConfig}>
      {children}
    </MathJaxContext>
  );
};

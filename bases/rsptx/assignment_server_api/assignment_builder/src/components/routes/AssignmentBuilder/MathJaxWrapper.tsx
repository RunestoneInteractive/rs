import { MathJaxBaseContext, MathJaxContext, MathJaxSubscriberProps } from "better-react-mathjax";
import { ReactNode, useState } from "react";

import { mathJaxMacros } from "./mathMacros";

interface MathJaxWrapperProps {
  children: ReactNode;
}

type MathJaxMacroMap = Record<string, string | [string, number] | [string, number, string]>;

interface MathJaxTexInputJax {
  name?: string;
  parseOptions?: {
    options?: {
      macros?: MathJaxMacroMap;
      packages?: string[];
    };
  };
}

interface MathJaxLike {
  tex?: {
    macros?: MathJaxMacroMap;
    packages?: string[] | { "[+]"?: string[]; "[-]"?: string[] };
  };
  loader?: {
    load?: string[] | ((...paths: string[]) => Promise<unknown>);
  };
  config?: {
    tex?: {
      macros?: MathJaxMacroMap;
    };
  };
  startup?: {
    promise?: Promise<unknown>;
    document?: {
      inputJax?: MathJaxTexInputJax | MathJaxTexInputJax[];
    };
  };
  typesetPromise?: (...args: unknown[]) => Promise<unknown>;
  typesetClear?: (...args: unknown[]) => void;
  _?: {
    input?: {
      tex?: {
        configmacros?: {
          ConfigMacrosConfiguration?: {
            ConfigMacrosConfiguration?: {
              config?: (cfg: unknown, jax: MathJaxTexInputJax) => void;
            };
          };
        };
      };
    };
  };
}

interface RunestoneMathJaxWindow {
  MathJax?: unknown;
  runestoneMathReady?: Promise<unknown>;
}

// Match the CDN Runestone uses in components/rsptx/templates/common/static_assets_min.html
// so a standalone build hits the same cached copy of MathJax 3.
const RUNESTONE_MATHJAX_SRC = "https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js";

const BUILDER_TEX_PACKAGES = ["boldsymbol", "color"] as const;
const BUILDER_LOADER_EXTENSIONS = ["[tex]/boldsymbol", "[tex]/color"] as const;
const PRELOADED_POLL_INTERVAL_MS = 50;
const PRELOADED_MAX_POLL_ATTEMPTS = 200;

const enhancedMathJaxInstances = new WeakSet<object>();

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

const getWindowMathJax = (): MathJaxLike | null => {
  if (typeof window === "undefined") {
    return null;
  }
  const mj = (window as RunestoneMathJaxWindow).MathJax;

  return typeof mj === "object" && mj !== null ? (mj as MathJaxLike) : null;
};

const hasPreloadedMathJax = (): boolean => getWindowMathJax() !== null;

interface LoadedMathJax extends MathJaxLike {
  typesetPromise: (...args: unknown[]) => Promise<unknown>;
}

const isLoadedMathJax = (value: unknown): value is LoadedMathJax =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as MathJaxLike).typesetPromise === "function";

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as PromiseLike<unknown>).then === "function";

const mergeMissingMacros = (target: MathJaxMacroMap): void => {
  for (const [name, definition] of Object.entries(mathJaxMacros)) {
    if (!(name in target)) {
      target[name] = definition;
    }
  }
};

// When Runestone's inline config object is present on window.MathJax before the
// CDN script boots, merge the builder's custom macros and packages into it
// without disturbing Runestone-owned options such as ignoreHtmlClass or startup.
const applyBuilderPreloadConfig = (mj: MathJaxLike): void => {
  if (isLoadedMathJax(mj)) {
    return;
  }

  mj.tex = mj.tex ?? {};
  mj.tex.macros = mj.tex.macros ?? {};
  mergeMissingMacros(mj.tex.macros);

  if (Array.isArray(mj.tex.packages)) {
    for (const pkg of BUILDER_TEX_PACKAGES) {
      if (!mj.tex.packages.includes(pkg)) {
        mj.tex.packages.push(pkg);
      }
    }
  } else {
    const existingPackages =
      mj.tex.packages && typeof mj.tex.packages === "object" ? mj.tex.packages : {};
    const extras = Array.isArray(existingPackages["[+]"]) ? [...existingPackages["[+]"]] : [];

    for (const pkg of BUILDER_TEX_PACKAGES) {
      if (!extras.includes(pkg)) {
        extras.push(pkg);
      }
    }
    mj.tex.packages = { ...existingPackages, "[+]": extras };
  }

  if (!mj.loader || typeof mj.loader !== "object") {
    mj.loader = { load: [...BUILDER_LOADER_EXTENSIONS] };
  } else if (typeof mj.loader.load !== "function") {
    const loadList = Array.isArray(mj.loader.load) ? mj.loader.load : [];

    for (const ext of BUILDER_LOADER_EXTENSIONS) {
      if (!loadList.includes(ext)) {
        loadList.push(ext);
      }
    }
    mj.loader.load = loadList;
  }
};

// Once MathJax has initialized, register the builder's macros on the live TeX
// input jax (via configmacros) and proactively load boldsymbol/color if absent.
const applyBuilderPostloadExtensions = (mj: MathJaxLike): void => {
  if (enhancedMathJaxInstances.has(mj)) {
    return;
  }
  enhancedMathJaxInstances.add(mj);

  if (mj.config?.tex) {
    mj.config.tex.macros = mj.config.tex.macros ?? {};
    mergeMissingMacros(mj.config.tex.macros);
  }
  if (mj.tex) {
    mj.tex.macros = mj.tex.macros ?? {};
    mergeMissingMacros(mj.tex.macros);
  }

  const rawInputJax = mj.startup?.document?.inputJax;
  const jaxList = Array.isArray(rawInputJax) ? rawInputJax : rawInputJax ? [rawInputJax] : [];
  const texJax = jaxList.find((jax) => jax?.name === "TeX");

  if (texJax?.parseOptions?.options) {
    // Mutate options.macros in place so MathJax's expandable option wrapper
    // prototype is preserved before re-running configmacros.
    if (!texJax.parseOptions.options.macros) {
      texJax.parseOptions.options.macros = {};
    }
    mergeMissingMacros(texJax.parseOptions.options.macros);

    const configMacrosCfg =
      mj._?.input?.tex?.configmacros?.ConfigMacrosConfiguration?.ConfigMacrosConfiguration;

    if (typeof configMacrosCfg?.config === "function") {
      configMacrosCfg.config(configMacrosCfg, texJax);
    }
  }

  if (typeof mj.loader?.load === "function") {
    const loadedPackages = new Set(
      Array.isArray(texJax?.parseOptions?.options?.packages)
        ? texJax.parseOptions.options.packages
        : []
    );
    const missingExtensions = BUILDER_TEX_PACKAGES.filter((pkg) => !loadedPackages.has(pkg)).map(
      (pkg) => `[tex]/${pkg}`
    );

    if (missingExtensions.length > 0) {
      void Promise.resolve(mj.loader.load(...missingExtensions)).catch(() => undefined);
    }
  }
};

const finalizePreloadedMathJax = async (mj: MathJaxLike): Promise<MathJaxLike> => {
  if (isThenable(mj.startup?.promise)) {
    await mj.startup.promise;
  }
  applyBuilderPostloadExtensions(mj);
  return mj;
};

const resolvePreloadedMathJax = (): Promise<MathJaxLike> => {
  const initial = getWindowMathJax();

  if (initial && !isLoadedMathJax(initial)) {
    applyBuilderPreloadConfig(initial);
  }

  if (isLoadedMathJax(initial)) {
    return finalizePreloadedMathJax(initial);
  }

  const readyPromise = (window as RunestoneMathJaxWindow).runestoneMathReady;

  if (isThenable(readyPromise)) {
    return Promise.resolve(readyPromise).then((loaded) => {
      const candidate = isLoadedMathJax(loaded) ? loaded : getWindowMathJax();

      if (!isLoadedMathJax(candidate)) {
        throw new Error("Preloaded MathJax failed to initialize");
      }
      return finalizePreloadedMathJax(candidate);
    });
  }

  if (isThenable(initial?.startup?.promise)) {
    return Promise.resolve(initial.startup.promise).then(() => {
      const candidate = getWindowMathJax();

      if (!isLoadedMathJax(candidate)) {
        throw new Error("Preloaded MathJax failed to initialize");
      }
      return finalizePreloadedMathJax(candidate);
    });
  }

  return new Promise<MathJaxLike>((resolve, reject) => {
    let attempts = 0;

    const poll = () => {
      const mj = getWindowMathJax();

      if (isLoadedMathJax(mj)) {
        finalizePreloadedMathJax(mj).then(resolve, reject);
        return;
      }

      const lateReady = (window as RunestoneMathJaxWindow).runestoneMathReady;

      if (isThenable(lateReady)) {
        Promise.resolve(lateReady)
          .then((loaded) => {
            const candidate = isLoadedMathJax(loaded) ? loaded : getWindowMathJax();

            if (!isLoadedMathJax(candidate)) {
              throw new Error("Preloaded MathJax failed to initialize");
            }
            return finalizePreloadedMathJax(candidate);
          })
          .then(resolve, reject);
        return;
      }

      if (isThenable(mj?.startup?.promise)) {
        Promise.resolve(mj.startup.promise)
          .then(() => {
            const candidate = getWindowMathJax();

            if (!isLoadedMathJax(candidate)) {
              throw new Error("Preloaded MathJax failed to initialize");
            }
            return finalizePreloadedMathJax(candidate);
          })
          .then(resolve, reject);
        return;
      }

      attempts += 1;
      if (attempts >= PRELOADED_MAX_POLL_ATTEMPTS) {
        reject(new Error("Timed out waiting for preloaded MathJax to initialize"));
        return;
      }

      setTimeout(poll, PRELOADED_POLL_INTERVAL_MS);
    };

    poll();
  });
};

const buildPreloadedContextValue = (): MathJaxSubscriberProps => {
  const resolved = resolvePreloadedMathJax();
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
  // Decide once at mount whether to reuse Runestone's preloaded MathJax or
  // let MathJaxContext load it standalone. Checking window.MathJax on later
  // renders would flip standalone builds onto the preloaded branch after
  // MathJaxContext populates window.MathJax, remounting children.
  const [preloadedValue] = useState<MathJaxSubscriberProps | null>(() =>
    hasPreloadedMathJax() ? buildPreloadedContextValue() : null
  );

  if (preloadedValue) {
    // Runestone's static_assets_min.html already owns window.MathJax (with the
    // ignoreHtmlClass we rely on). Reuse that live instance instead of letting
    // MathJaxContext inject a second CDN copy and replace window.MathJax with
    // this plain config object. See issue #1333.
    return (
      <MathJaxBaseContext.Provider value={preloadedValue}>{children}</MathJaxBaseContext.Provider>
    );
  }

  return (
    <MathJaxContext src={RUNESTONE_MATHJAX_SRC} config={mathJaxConfig}>
      {children}
    </MathJaxContext>
  );
};

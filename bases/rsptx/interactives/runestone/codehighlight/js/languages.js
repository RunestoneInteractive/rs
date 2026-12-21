// ***********************************************************************
// |docname| - Languages the code highlighter knows, loaded on demand
// ***********************************************************************
// Each name maps to a loader that imports a language only when a page has
// code in it; all of them at once would be over 170 KB compressed. A loader
// resolves to one of:
//
// - ``{parser}``: a Lezer parser, the same grammar the ActiveCode editor
//   uses (``@codemirror/lang-*`` packages wrap these), so code is tagged
//   exactly as in the editor.
// - ``{mode}``: a stream parser in CodeMirror 5's style, run by
//   ``run_mode.js``, as the editor runs it with ``StreamLanguage``.
//
// Nothing here may load the editor (see ``editor_free.test.js``): import
// ``@lezer/*`` grammars and ``@codemirror/legacy-modes``, never
// ``@codemirror/lang-*``, which load ``@codemirror/language``.
//
// To add a language, add it here and to ``activecode/js/ac_languages.js``,
// and give it a sample in ``codehighlight/test/languages.test.js``.
"use strict";

const lezer = (load) => async () => ({ parser: await load() });
const legacy = (load) => async () => ({ mode: await load() });

// Event attributes whose values the editor highlights as JavaScript, as
// listed in @codemirror/lang-html.
const eventAttributes = (
    "beforeunload copy cut dragstart dragover dragleave dragenter dragend " +
    "drag paste focus blur change click load mousedown mouseenter mouseleave " +
    "mouseup keydown keyup resize scroll unload"
)
    .split(" ")
    .map((name) => "on" + name);

// HTML with JavaScript and CSS inside it, nested as @codemirror/lang-html
// nests them (other script types stay plain text).
async function loadHtml() {
    const [html, javascript, css] = await Promise.all([
        import("@lezer/html"),
        import("@lezer/javascript"),
        import("@lezer/css"),
    ]);
    const jsTypes =
        /^(?:text|application)\/(?:x-)?(?:java|ecma)script$|^module$|^$/i;
    const cssTypes = /^(text\/)?(x-)?(stylesheet|css)$/i;
    const nesting = html.configureNesting(
        [
            {
                tag: "script",
                attrs: (attrs) => !attrs.type || jsTypes.test(attrs.type),
                parser: javascript.parser,
            },
            {
                tag: "style",
                attrs: (attrs) =>
                    (!attrs.lang || attrs.lang == "css") &&
                    (!attrs.type || cssTypes.test(attrs.type)),
                parser: css.parser,
            },
        ],
        [
            { name: "style", parser: css.parser.configure({ top: "Styles" }) },
            ...eventAttributes.map((name) => ({
                name,
                parser: javascript.parser,
            })),
        ],
    );
    return html.parser.configure({ wrap: nesting });
}

// Plain text: nothing is colored, but the code still gets line numbers,
// highlighted lines and the highlighter's background, as other code does.
const plainText = {
    token(stream) {
        stream.skipToEnd();
        return null;
    },
};

const loaders = {
    text: async () => ({ mode: plainText }),
    python: lezer(async () => (await import("@lezer/python")).parser),
    javascript: lezer(async () => (await import("@lezer/javascript")).parser),
    html: lezer(loadHtml),
    css: lezer(async () => (await import("@lezer/css")).parser),
    java: lezer(async () => (await import("@lezer/java")).parser),
    cpp: lezer(async () => (await import("@lezer/cpp")).parser),
    // The editor uses @codemirror/lang-sql, which loads the editor.
    sql: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/sql")).sqlite,
    ),
    kotlin: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/clike")).kotlin,
    ),
    octave: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/octave")).octave,
    ),
    gdscript: legacy(
        async () => (await import("./gdscript_mode.js")).gdscriptMode,
    ),
    go: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/go")).go,
    ),
    julia: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/julia")).julia,
    ),
    lua: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/lua")).lua,
    ),
    pascal: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/pascal")).pascal,
    ),
    perl: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/perl")).perl,
    ),
    r: legacy(async () => (await import("@codemirror/legacy-modes/mode/r")).r),
    ruby: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/ruby")).ruby,
    ),
    sas: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/sas")).sas,
    ),
    vb: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/vb")).vb,
    ),
    vbscript: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/vbscript")).vbScript,
    ),
    clojure: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/clojure")).clojure,
    ),
    commonlisp: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/commonlisp"))
                .commonLisp,
    ),
    scheme: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/scheme")).scheme,
    ),
    ocaml: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/mllike")).oCaml,
    ),
    fsharp: legacy(
        async () =>
            (await import("@codemirror/legacy-modes/mode/mllike")).fSharp,
    ),
    sml: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/mllike")).sml,
    ),
    stex: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/stex")).stex,
    ),
    xml: legacy(
        async () => (await import("@codemirror/legacy-modes/mode/xml")).xml,
    ),
};

// Other names for the languages above, including the ActiveCode
// ``data-lang`` values that differ.
const aliases = {
    python2: "python",
    python3: "python",
    htmlmixed: "html",
    c: "cpp",
    "c++": "cpp",
    matlab: "octave",
    MATLAB: "octave",
    lisp: "commonlisp",
    latex: "stex",
    tex: "stex",
};

function canonical(name) {
    return aliases[name] ?? name;
}

/** Whether the highlighter knows the language ``name``. */
export function hasCodeLanguage(name) {
    return Object.hasOwn(loaders, canonical(name));
}

/** Every name the highlighter accepts, aliases included. */
export function codeLanguageNames() {
    return [...Object.keys(loaders), ...Object.keys(aliases)];
}

const loaded = new Map();

/**
 * Load the language ``name``.
 *
 * @param {string} name
 * @returns {Promise<?({parser: import("@lezer/common").Parser} |
 *                    {mode: object})>} null for a language the highlighter
 *     doesn't know
 */
export function loadCodeLanguage(name) {
    const key = canonical(name);
    if (!Object.hasOwn(loaders, key)) return Promise.resolve(null);
    if (!loaded.has(key)) {
        const promise = loaders[key]().catch((error) => {
            loaded.delete(key);
            throw error;
        });
        loaded.set(key, promise);
    }
    return loaded.get(key);
}

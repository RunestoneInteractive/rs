// ***********************************************************************
// |docname| - GDScript (Godot 4) highlighting
// ***********************************************************************
// A stream parser in CodeMirror 5's style. Tokens are CodeMirror 6
// highlighting tag names (see ``@lezer/highlight``'s ``tags``) rather than
// CodeMirror 5 style names, so a theme colors them like any other language.
//
// The ActiveCode editor wraps it in ``StreamLanguage.define`` (see
// ``ac_languages.js``); the code highlighter runs it directly with
// ``run_mode.js``. It imports nothing, so code outside editors can use it
// without loading the editor.

const keywordList = (
    "extends class_name class const var func return if elif else for while " +
    "match break continue pass signal await breakpoint rpc super self " +
    "static enum assert preload load"
).split(" ");
const keywords = new RegExp(`^(${keywordList.join("|")})\\b`);
const atomList = ["true", "false", "null", "PI", "TAU", "INF", "NAN"];
const atoms = new RegExp(`^(${atomList.join("|")})\\b`);

export const gdscriptMode = {
    name: "gdscript",
    token(stream) {
        if (stream.eatSpace()) return null;

        // Line comments
        if (stream.match(/^#.*/)) return "comment";

        // GDScript 4 StringNames (&"") and NodePaths (^"")
        if (
            stream.match(/^&"([^"\\]|\\.)*"/) ||
            stream.match(/^&'([^'\\]|\\.)*'/) ||
            stream.match(/^\^"([^"\\]|\\.)*"/) ||
            stream.match(/^\^'([^'\\]|\\.)*'/)
        )
            return "string.special";

        // Standard strings
        if (
            stream.match(/^"([^"\\]|\\.)*"/) ||
            stream.match(/^'([^'\\]|\\.)*'/)
        )
            return "string";

        // Godot 4 annotations (@export, @onready, @tool)
        if (stream.match(/^@[a-zA-Z_]\w*/)) return "meta";

        // Node access shorthands ($Path or %UniqueNode)
        if (stream.match(/^\$[a-zA-Z_]\w*/) || stream.match(/^%[a-zA-Z_]\w*/))
            return "variableName.special";

        if (stream.match(keywords)) return "keyword";

        // Before the class names, which would otherwise claim PI, TAU, ...
        if (stream.match(atoms)) return "atom";

        // Engine and user classes (Sprite2D, Vector2, ...) and the
        // lowercase primitive types
        if (stream.match(/^[A-Z][a-zA-Z0-9_]*\b/)) return "typeName";
        if (stream.match(/^(int|float|bool)\b/)) return "typeName";

        // Hex, binary, and decimal numbers, with underscores
        if (stream.match(/^(0x[0-9a-fA-F_]+|0b[01_]+|\d[\d_]*(\.\d[\d_]*)?)/))
            return "number";

        stream.next();
        return null;
    },
    languageData: {
        commentTokens: { line: "#" },
        // for autocomplete "as you type"
        autocomplete: [...keywordList, ...atomList, "int", "float", "bool"],
    },
};

// The code highlighter must not load the CodeMirror editor, which would add
// about 80 KB compressed to every page with code on it. This follows every
// import, static or dynamic, from codehighlight/js/ through the packages it
// reaches, and fails if any of them is part of the editor.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sources = resolve(here, "../js");
const nodeModules = resolve(here, "../../../node_modules");

const forbidden = [
    /^@codemirror\/(view|state|language|autocomplete|commands|search|lint|lang-.*)$/,
    /^@uiw\//,
];

// import x from "y", import "y", export ... from "y", import("y")
const importPattern =
    /(?:\bimport\s*(?:[\w*{}\s,$]+\s*from\s*)?|\bexport\s*[\w*{}\s,$]*\s*from\s*|\bimport\s*\(\s*)["']([^"']+)["']/g;

const modulePattern = /^(\.{1,2}\/|@[\w.-]+\/)?[\w.-]+(\/[\w.-]+)*$/;

function specifiers(file) {
    // Line comments first: they may hold "/*", as in "@lezer/*".
    const text = readFileSync(file, "utf8")
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/\/\*[\s\S]*?\*\//g, "");
    // Grammar tables in the packages hold words such as "import", so keep
    // only what is shaped like a module name.
    return [...text.matchAll(importPattern)]
        .map((m) => m[1])
        .filter((specifier) => modulePattern.test(specifier));
}

function packageName(specifier) {
    const parts = specifier.split("/");
    return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

// The ES module file of a condition value in "exports": the "import" or
// "default" condition, or a plain path.
function conditionTarget(value) {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return conditionTarget(value[0]);
    if (value && typeof value === "object") {
        return conditionTarget(value.import ?? value.module ?? value.default);
    }
    return undefined;
}

// The file a package specifier such as "@codemirror/legacy-modes/mode/sql"
// loads, from the package's "exports" (exact or with one "*"), else its
// "module" or "main" entry, else the path itself.
function packageFile(specifier) {
    const name = packageName(specifier);
    const root = join(nodeModules, name);
    const manifest = join(root, "package.json");
    if (!existsSync(manifest)) return undefined;
    const pkg = JSON.parse(readFileSync(manifest, "utf8"));
    const subpath = "." + specifier.slice(name.length);
    let exports = pkg.exports;
    if (typeof exports === "string" || exports?.import || exports?.default) {
        exports = { ".": exports };
    }
    let target;
    if (exports) {
        for (const [key, value] of Object.entries(exports)) {
            const [before, after] = key.split("*");
            if (after === undefined) {
                if (key === subpath) target = conditionTarget(value);
            } else if (
                subpath.startsWith(before) &&
                subpath.endsWith(after) &&
                subpath.length >= key.length - 1
            ) {
                const middle = subpath.slice(
                    before.length,
                    subpath.length - after.length,
                );
                target = conditionTarget(value)?.replace("*", middle);
            }
        }
    } else if (subpath === ".") {
        target = pkg.module ?? pkg.main ?? "index.js";
    } else {
        target = subpath;
    }
    return target === undefined ? undefined : existing(resolve(root, target));
}

// A module file, allowing an import that leaves off ".js".
function existing(file) {
    return [file, file + ".js"].find(
        (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
    );
}

// Every module and package the highlighter can reach.
function reachable() {
    const files = readdirSync(sources)
        .filter((f) => f.endsWith(".js"))
        .map((f) => join(sources, f));
    const seenFiles = new Set();
    const packages = new Map(); // name -> the file that imports it
    while (files.length) {
        const file = files.pop();
        if (seenFiles.has(file)) continue;
        seenFiles.add(file);
        for (const specifier of specifiers(file)) {
            if (specifier.startsWith(".")) {
                const target = existing(resolve(dirname(file), specifier));
                if (target) files.push(target);
                continue;
            }
            const name = packageName(specifier);
            if (!packages.has(name)) packages.set(name, file);
            if (!forbidden.some((p) => p.test(name))) {
                const target = packageFile(specifier);
                if (target) files.push(target);
            }
        }
    }
    return { files: seenFiles, packages };
}

describe("the code highlighter", () => {
    const { files, packages } = reachable();

    it("reaches its grammars", () => {
        for (const name of [
            "@lezer/highlight",
            "@lezer/python",
            "@lezer/html",
            "@codemirror/legacy-modes",
            "@codemirror/streamparser",
        ]) {
            expect(packages.has(name), name).toBe(true);
        }
        // every language module, its grammar included
        expect(files.size).toBeGreaterThan(30);
    });

    it("never loads the editor", () => {
        const editor = [...packages]
            .filter(([name]) => forbidden.some((p) => p.test(name)))
            .map(([name, from]) => `${name} (from ${from})`);
        expect(editor).toEqual([]);
    });
});

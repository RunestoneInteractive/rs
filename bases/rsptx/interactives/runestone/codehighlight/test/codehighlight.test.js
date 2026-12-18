// Tests for codehighlight.js: coloring marked code in the page.
import { describe, it, expect, beforeEach } from "vitest";
import {
    highlightAllUnder,
    highlightElement,
    setColorScheme,
    stylesheet,
} from "../js/codehighlight.js";
import {
    highlightCodeUnder,
    highlightMarkedCode,
} from "../js/highlight_code_under.js";

function page(html) {
    document.body.innerHTML = html;
    return document.body;
}

const sheet = () => document.querySelector("style[data-runestone-code]");

beforeEach(() => {
    sheet()?.remove();
    setColorScheme("page");
});

describe("highlightAllUnder", () => {
    it("colors marked code and keeps its text", async () => {
        const text = 'def f(x):\n    return "hi"  # c\n';
        const root = page(
            `<pre><code data-syntax-highlight-language="python">${text}</code></pre>`,
        );
        await highlightAllUnder(root);
        const code = root.querySelector("code");
        expect(code.textContent).toBe(text);
        expect(code.classList.contains("rs-code")).toBe(true);
        expect(code.parentElement.classList.contains("rs-code-block")).toBe(
            true,
        );
        const keyword = [...code.querySelectorAll("span")].find(
            (s) => s.textContent === "def",
        );
        expect(keyword.className).toMatch(
            /^rs-code-light-\d+ rs-code-dark-\d+$/,
        );
        expect(sheet()).not.toBeNull();
    });

    it("colors inline code", async () => {
        const root = page(
            '<p>Use <code data-syntax-highlight-language="java">int x = 1;</code> here.</p>',
        );
        await highlightAllUnder(root);
        const code = root.querySelector("code");
        expect(code.textContent).toBe("int x = 1;");
        expect(code.querySelector("span")).not.toBeNull();
        expect(code.classList.contains("rs-code-lines")).toBe(false);
    });

    it("leaves unknown languages, unmarked code and code with elements alone", async () => {
        const root = page(
            '<code data-syntax-highlight-language="brainfudge">+++</code>' +
                "<code>x = 1</code>" +
                '<code data-syntax-highlight-language="python">x = <b>1</b></code>',
        );
        const before = root.innerHTML;
        await highlightAllUnder(root);
        expect(root.innerHTML).toBe(before);
    });

    it("colors code once", async () => {
        const root = page(
            '<code data-syntax-highlight-language="python">x = 1</code>',
        );
        await highlightAllUnder(root);
        const once = root.innerHTML;
        await highlightAllUnder(root);
        expect(root.innerHTML).toBe(once);
    });

    it("colors a root that is itself marked code", async () => {
        const root = page(
            '<code data-syntax-highlight-language="css">p { color: red }</code>',
        );
        await highlightElement(root.firstChild);
        expect(root.firstChild.querySelector("span")).not.toBeNull();
    });

    it("colors stream-parser languages", async () => {
        const root = page(
            "<pre><code data-syntax-highlight-language=\"sql\">SELECT 1 FROM t WHERE a = 'b';</code></pre>",
        );
        await highlightAllUnder(root);
        const spans = [...root.querySelectorAll("span")];
        expect(spans.find((s) => s.textContent === "SELECT")).toBeDefined();
    });
});

describe("lines", () => {
    it("numbers lines, keeping every line break in the text", async () => {
        const text = "a = 1\nb = 2\n";
        const root = page(
            `<pre data-line-numbers="yes"><code data-syntax-highlight-language="python">${text}</code></pre>`,
        );
        await highlightAllUnder(root);
        const pre = root.querySelector("pre");
        const lines = pre.querySelectorAll(".rs-code-line");
        expect(pre.classList.contains("rs-code-numbered")).toBe(true);
        expect(lines.length).toBe(2);
        expect(lines[0].textContent).toBe("a = 1\n");
        expect(lines[1].textContent).toBe("b = 2\n");
        expect(pre.textContent).toBe(text);
    });

    it("numbers and highlights lines of plain text", async () => {
        const root = page(
            '<pre data-line-numbers="yes" data-highlight-lines="2"><code data-syntax-highlight-language="text">one\ntwo</code></pre>',
        );
        await highlightAllUnder(root);
        const lines = [...root.querySelectorAll(".rs-code-line")];
        expect(lines.map((line) => line.tagName)).toEqual(["SPAN", "MARK"]);
        expect(root.querySelector("code span:not(.rs-code-line)")).toBeNull();
        expect(
            root.querySelector("pre").classList.contains("rs-code-block"),
        ).toBe(true);
    });

    it("doesn't number lines for data-line-numbers='no'", async () => {
        const root = page(
            '<pre data-line-numbers="no"><code data-syntax-highlight-language="python">a\nb</code></pre>',
        );
        await highlightAllUnder(root);
        expect(root.querySelector(".rs-code-line")).toBeNull();
        expect(
            root.querySelector("pre").classList.contains("rs-code-numbered"),
        ).toBe(false);
    });

    it("marks highlighted lines", async () => {
        const root = page(
            '<pre data-highlight-lines="2, 4-5"><code data-syntax-highlight-language="python">a\nb\nc\nd\ne\nf</code></pre>',
        );
        await highlightAllUnder(root);
        const marks = [...root.querySelectorAll("mark.rs-code-line")];
        expect(marks.map((m) => m.textContent)).toEqual(["b\n", "d\n", "e\n"]);
        expect(root.querySelectorAll(".rs-code-line").length).toBe(6);
        expect(root.querySelector("pre").textContent).toBe("a\nb\nc\nd\ne\nf");
    });

    it("sizes the numbers for the longest", async () => {
        const text = Array.from({ length: 120 }, (_, i) => `x${i}`).join("\n");
        const root = page(
            `<pre data-line-numbers="yes"><code data-syntax-highlight-language="python">${text}</code></pre>`,
        );
        await highlightAllUnder(root);
        const code = root.querySelector("code");
        expect(code.style.getPropertyValue("--rs-code-digits")).toBe("3");
    });
});

describe("stylesheet", () => {
    it("follows the page's mode, painting the dark background only", () => {
        const css = stylesheet("page");
        expect(css).toContain(
            ':root:not(.dark-mode):not([data-theme="dark"]) .rs-code-light-0',
        );
        expect(css).toContain(":root.dark-mode .rs-code-dark-0");
        expect(css).toContain(':root[data-theme="dark"] .rs-code-dark-0');
        expect(css).toMatch(
            /:root\.dark-mode pre\.rs-code-block[^{]*\{ background-color: #1e1e1e \}/,
        );
        expect(css).not.toMatch(
            /pre\.rs-code-block[^{]*\{ background-color: #ffffff/,
        );
    });

    it("keeps code light under the light scheme", () => {
        const css = stylesheet("light");
        expect(css).not.toContain("rs-code-dark");
        expect(css).toMatch(
            /pre\.rs-code-block[^{]*\{ background-color: #ffffff \}/,
        );
    });

    it("gives light-scheme tokens only light classes", async () => {
        setColorScheme("light");
        const root = page(
            '<code data-syntax-highlight-language="python">def f(): pass</code>',
        );
        await highlightAllUnder(root);
        for (const span of root.querySelectorAll("span")) {
            expect(span.className).toMatch(/^rs-code-light-\d+$/);
        }
    });
});

describe("highlightCodeUnder", () => {
    it("does nothing without marked code", async () => {
        const root = page("<pre><code>x = 1</code></pre>");
        await highlightMarkedCode(root);
        expect(sheet()).toBeNull();
    });

    it("also runs Prism when a book loads it", async () => {
        const seen = [];
        globalThis.Prism = { highlightAllUnder: (root) => seen.push(root) };
        try {
            const root = page(
                '<code data-syntax-highlight-language="python">x = 1</code>',
            );
            await highlightCodeUnder(root);
            expect(seen).toEqual([root]);
            expect(root.querySelector("span")).not.toBeNull();
        } finally {
            delete globalThis.Prism;
        }
    });
});

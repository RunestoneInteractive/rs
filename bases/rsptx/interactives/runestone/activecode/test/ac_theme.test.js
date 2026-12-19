// Tests for ac_theme.js: editors follow the page's light/dark mode, as set
// by PreTeXt (``dark-mode`` class) or Runestone (``data-theme``).
// No jquery-globals import: the editor must work without jQuery.
import { describe, it, expect, beforeEach } from "vitest";
import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { ACEditor } from "../js/ac_editor.js";
import {
    DEFAULT_THEME,
    isDarkPage,
    registerTheme,
    themeFor,
} from "../js/ac_theme.js";
import {
    lineFills,
    vscodeDark,
    vscodeLight,
} from "../../codehighlight/js/colors.js";

const root = document.documentElement;

function makeEditor(options = {}) {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    return new ACEditor(parent, { value: "x = 1", ...options });
}

const isDark = (ed) => ed.view.state.facet(EditorView.darkTheme);

// MutationObserver callbacks run as microtasks.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
    document.body.innerHTML = "";
    root.classList.remove("dark-mode");
    root.removeAttribute("data-theme");
    await settle();
});

describe("isDarkPage", () => {
    it("is false on a plain page", () => {
        expect(isDarkPage()).toBe(false);
    });

    it("follows PreTeXt's dark-mode class", () => {
        root.classList.add("dark-mode");
        expect(isDarkPage()).toBe(true);
    });

    it("follows Runestone's data-theme attribute", () => {
        root.setAttribute("data-theme", "dark");
        expect(isDarkPage()).toBe(true);
        root.setAttribute("data-theme", "light");
        expect(isDarkPage()).toBe(false);
    });
});

describe("editors follow the page", () => {
    it("starts light on a light page and dark on a dark one", () => {
        expect(isDark(makeEditor())).toBe(false);
        root.classList.add("dark-mode");
        expect(isDark(makeEditor())).toBe(true);
    });

    it("switches every editor when PreTeXt toggles dark mode", async () => {
        const a = makeEditor();
        const b = makeEditor();
        root.classList.add("dark-mode");
        await settle();
        expect(isDark(a)).toBe(true);
        expect(isDark(b)).toBe(true);
        root.classList.remove("dark-mode");
        await settle();
        expect(isDark(a)).toBe(false);
        expect(isDark(b)).toBe(false);
    });

    it("switches when Runestone's data-theme changes", async () => {
        const ed = makeEditor();
        root.setAttribute("data-theme", "dark");
        await settle();
        expect(isDark(ed)).toBe(true);
        root.setAttribute("data-theme", "light");
        await settle();
        expect(isDark(ed)).toBe(false);
    });

    it("keeps the text, undo history and locks across a switch", async () => {
        const ed = makeEditor({ value: "a\nb\nc" });
        ed.setLockedRegions({ prefix: 2 });
        ed.view.dispatch({ changes: { from: 3, insert: "!" } });
        root.classList.add("dark-mode");
        await settle();
        expect(ed.getValue()).toBe("a\nb!\nc");
        expect(ed.dom.querySelectorAll(".ac-locked-line").length).toBe(1);
        undo(ed.view);
        expect(ed.getValue()).toBe("a\nb\nc");
    });

    it("ignores other class changes on <html>", async () => {
        const ed = makeEditor();
        const before = ed.view.state;
        root.classList.add("some-other-class");
        await settle();
        expect(ed.view.state).toBe(before);
        root.classList.remove("some-other-class");
    });

    it("stops following once destroyed", async () => {
        const ed = makeEditor();
        ed.destroy();
        root.classList.add("dark-mode");
        await settle();
        expect(isDark(ed)).toBe(false);
    });
});

describe("theme registry", () => {
    it("defaults to the VS Code pair", () => {
        expect(DEFAULT_THEME).toBe("vscode");
        expect(themeFor("no-such-theme", true)).toBe(themeFor("vscode", true));
    });

    it("keeps the runestone theme available", () => {
        const light = themeFor("runestone", false);
        const dark = themeFor("runestone", true);
        expect(light).not.toBe(themeFor("vscode", false));
        expect(dark).not.toBe(themeFor("vscode", true));
        expect(light).not.toBe(dark);
    });

    it("keeps the shared editor font", () => {
        for (const dark of [false, true]) {
            if (dark) root.classList.add("dark-mode");
            const scroller = makeEditor().dom.querySelector(".cm-scroller");
            expect(getComputedStyle(scroller).fontFamily).toContain(
                "--font-monospace",
            );
        }
    });

    // As CodeMirror 5 did, rather than PreTeXt's .93rem for other code.
    it("takes the page's font size, in PreTeXt too", () => {
        const size = (ptx) => {
            document.body.className = ptx ? "ptx-runestone-container" : "";
            const scroller = makeEditor().dom.querySelector(".cm-scroller");
            return getComputedStyle(scroller).fontSize;
        };
        expect(size(true)).toBe(size(false));
        document.body.className = "";
    });

    registerTheme("test-pair", {
        light: EditorView.editorAttributes.of({ "data-test-theme": "light" }),
        dark: [
            EditorView.theme({}, { dark: true }),
            EditorView.editorAttributes.of({ "data-test-theme": "dark" }),
        ],
    });

    it("uses the named theme's light and dark halves", async () => {
        const ed = makeEditor({ theme: "test-pair" });
        expect(ed.dom.getAttribute("data-test-theme")).toBe("light");
        root.classList.add("dark-mode");
        await settle();
        expect(ed.dom.getAttribute("data-test-theme")).toBe("dark");
        expect(isDark(ed)).toBe(true);
    });

    it("falls back to the default theme for an unknown name", () => {
        root.classList.add("dark-mode");
        const ed = makeEditor({ theme: "no-such-theme" });
        expect(isDark(ed)).toBe(true);
        expect(ed.dom.hasAttribute("data-test-theme")).toBe(false);
    });
});

// WCAG contrast of every text color in the vscode theme, on each fill a line
// can have, and of the line numbers on the gutter.
describe("vscode theme contrast", () => {
    const parse = (color) => {
        const rgba = color.match(/rgba\((.*)\)/);
        if (rgba) return rgba[1].split(",").map(Number);
        const h = color.slice(1);
        const full = h.length <= 4 ? [...h].map((c) => c + c).join("") : h;
        const n = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
        const a = full.length === 8 ? parseInt(full.slice(6), 16) / 255 : 1;
        return [...n, a];
    };
    const over = (top, [R, G, B]) => {
        const [r, g, b, a] = parse(top);
        return [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)];
    };
    const luminance = (rgb) => {
        const [r, g, b] = rgb.map((v) => {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    };

    const cases = [
        { mode: "light", ...vscodeLight, fills: lineFills.light },
        { mode: "dark", ...vscodeDark, fills: lineFills.dark },
    ];

    // Each color that is under 4.5:1 on any background.
    const failures = (colors, backgrounds) =>
        [...new Set(colors.filter(Boolean))]
            .map((color) => [
                color,
                Math.min(...backgrounds.map((b) => contrast(parse(color), b))),
            ])
            .filter(([, worst]) => worst < 4.5)
            .map(([color, worst]) => `${color} ${worst.toFixed(2)}`);

    for (const { mode, settings, styles, fills } of cases) {
        const bg = parse(settings.background).slice(0, 3);

        it(`keeps ${mode} code text at 4.5:1 or better`, () => {
            const lines = [
                bg,
                ...Object.values(fills).map((fill) => over(fill, bg)),
            ];
            const colors = [settings.foreground, ...styles.map((s) => s.color)];
            expect(failures(colors, lines)).toEqual([]);
        });

        it(`keeps ${mode} line numbers at 4.5:1 or better`, () => {
            const gutter = parse(settings.gutterBackground).slice(0, 3);
            expect(failures([settings.gutterForeground], [gutter])).toEqual([]);
        });
    }

    // Outside editors, light code keeps the page's background: PreTeXt's
    // program listings, inline code and ebook code. Lines there can be
    // highlighted but never locked.
    it("keeps light highlighted code at 4.5:1 or better on PreTeXt pages", () => {
        const backgrounds = ["#fdfdfd", "#f4f4f4", "#f5f5f5"].flatMap(
            (color) => {
                const bg = parse(color).slice(0, 3);
                return [bg, over(lineFills.light.highlighted, bg)];
            },
        );
        const { settings, styles } = vscodeLight;
        const colors = [settings.foreground, ...styles.map((s) => s.color)];
        expect(failures(colors, backgrounds)).toEqual([]);
    });
});

// Tests for colors.js: the VS Code tables are a faithful copy of the
// package's, and the fixes only change the colors they name.
import { describe, it, expect } from "vitest";
import {
    defaultSettingsVscodeDark,
    defaultSettingsVscodeLight,
    vscodeDarkStyle as packageDarkStyle,
    vscodeLightStyle as packageLightStyle,
} from "@uiw/codemirror-theme-vscode";
import {
    vscodeDark,
    vscodeDarkFixes,
    vscodeDarkSettings,
    vscodeDarkStyle,
    vscodeLight,
    vscodeLightFixes,
    vscodeLightSettings,
    vscodeLightStyle,
} from "../js/colors.js";

const withoutFont = ({ fontFamily, ...settings }) => settings;

describe("the copy of @uiw/codemirror-theme-vscode", () => {
    it("matches the package's light settings and styles", () => {
        expect(vscodeLightSettings).toEqual(
            withoutFont(defaultSettingsVscodeLight),
        );
        expect(vscodeLightStyle).toEqual(packageLightStyle);
    });

    it("matches the package's dark settings and styles", () => {
        expect(vscodeDarkSettings).toEqual(
            withoutFont(defaultSettingsVscodeDark),
        );
        expect(vscodeDarkStyle).toEqual(packageDarkStyle);
    });
});

describe("contrast fixes", () => {
    const cases = [
        ["light", vscodeLight, vscodeLightStyle, vscodeLightFixes],
        ["dark", vscodeDark, vscodeDarkStyle, vscodeDarkFixes],
    ];
    for (const [mode, theme, original, fixes] of cases) {
        it(`change only the ${mode} colors they name`, () => {
            theme.styles.forEach((style, i) => {
                const before = original[i].color;
                expect(style.color).toBe(fixes[before] ?? before);
                expect(style.tag).toBe(original[i].tag);
            });
        });

        it(`name only ${mode} colors the theme uses`, () => {
            const used = new Set([
                ...original.map((s) => s.color),
                theme.settings.gutterForeground,
                mode === "light"
                    ? vscodeLightSettings.gutterForeground
                    : vscodeDarkSettings.gutterForeground,
            ]);
            for (const color of Object.keys(fixes)) {
                expect(used.has(color)).toBe(true);
            }
        });
    }
});

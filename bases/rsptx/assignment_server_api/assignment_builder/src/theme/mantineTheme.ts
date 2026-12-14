import { createTheme, CSSVariablesResolver, MantineColorsTuple } from "@mantine/core";
import type { MouseEvent } from "react";

const brand: MantineColorsTuple = [
  "#eef2ff",
  "#e0e7ff",
  "#c7d2fe",
  "#a5b4fc",
  "#818cf8",
  "#6366f1",
  "#4f46e5",
  "#4338ca",
  "#3730a3",
  "#312e81"
];

const slate: MantineColorsTuple = [
  "#f8fafc",
  "#f1f5f9",
  "#e2e8f0",
  "#cbd5e1",
  "#94a3b8",
  "#64748b",
  "#475569",
  "#334155",
  "#1e293b",
  "#0f172a"
];

const SANS_FONT_STACK = "var(--rs-font-sans)";

const MONO_FONT_STACK = "var(--rs-font-mono)";

/**
 * Mantine's light-scheme dimmed text (gray-6) and placeholders (gray-5) fall
 * short of the 4.5:1 contrast WCAG asks of text. Both take the app's own muted
 * text color instead, which meets it on the white and slate-50 surfaces. The
 * text of gray "light" badges and buttons (gray-6 on a gray tint) takes a
 * darker slate for the same reason. Blue "light" badges and buttons (blue-6 on
 * a blue tint, 3.2:1) take the app's info text blue, and green ones (green-6 on
 * a green tint, 2.2:1) the app's success text green.
 *
 * Mantine's red (red-6) is 3.3:1 against white, whether it is the text of a
 * subtle, light or outline red button, the fill behind white text on a filled
 * one, or an input's error message. Each takes the app's own danger reds
 * instead: the danger red where it meets white, the darker danger text where
 * it sits on a red tint or is hovered.
 */
export const mantineCssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    "--mantine-color-dimmed": "var(--rs-text-muted)",
    "--mantine-color-placeholder": "var(--rs-text-muted)",
    "--mantine-color-gray-light-color": "var(--rs-neutral-600)",
    "--mantine-color-blue-light-color": "var(--rs-info-text)",
    "--mantine-color-green-light-color": "var(--rs-success-text)",
    "--mantine-color-red-filled": "var(--rs-danger)",
    "--mantine-color-red-filled-hover": "var(--rs-danger-text)",
    "--mantine-color-red-outline": "var(--rs-danger)",
    "--mantine-color-red-light-color": "var(--rs-danger-text)",
    "--mantine-color-red-text": "var(--rs-danger-text)",
    "--mantine-color-error": "var(--rs-danger-text)"
  },
  dark: {}
});

/**
 * Mantine skips a picker's clear button when tabbing and hides it from screen
 * readers, so only a mouse could empty a field once a value was chosen. These
 * props make the button reachable and named. A press from the keyboard leaves
 * focus on the button, which goes away with the value, so focus goes back to
 * the field; a click keeps focus where it was.
 *
 * Every Select, MultiSelect and TagsInput takes them through the theme with a
 * general name. A field can name its button more precisely by passing them
 * with its own name.
 */
export const pickerClearButtonProps = (name = "Clear selection") => ({
  tabIndex: undefined,
  "aria-hidden": undefined,
  "aria-label": name,
  onClick: (event: MouseEvent<HTMLButtonElement>) => {
    if (document.activeElement === event.currentTarget) {
      event.currentTarget.closest(".mantine-Input-wrapper")?.querySelector("input")?.focus();
    }
  }
});

export const mantineTheme = createTheme({
  primaryColor: "brand",
  primaryShade: { light: 6, dark: 5 },
  colors: {
    brand,
    slate
  },
  defaultRadius: "md",
  fontFamily: SANS_FONT_STACK,
  fontFamilyMonospace: MONO_FONT_STACK,
  headings: { fontFamily: SANS_FONT_STACK, fontWeight: "650" },
  radius: {
    xs: "6px",
    sm: "8px",
    md: "12px",
    lg: "16px",
    xl: "20px"
  },
  spacing: {
    xs: "0.5rem",
    sm: "0.75rem",
    md: "1rem",
    lg: "1.5rem",
    xl: "2rem"
  },
  fontSizes: {
    xs: "0.75rem",
    sm: "0.8125rem",
    md: "0.875rem",
    lg: "1rem",
    xl: "1.25rem"
  },
  shadows: {
    xs: "var(--rs-shadow-xs)",
    sm: "var(--rs-shadow-sm)",
    md: "var(--rs-shadow-md)",
    lg: "var(--rs-shadow-overlay)",
    xl: "var(--rs-shadow-modal)"
  },
  components: {
    Modal: {
      defaultProps: {
        radius: "lg",
        shadow: "xl",
        overlayProps: { blur: 2 },
        transitionProps: { transition: "pop", duration: 200 },
        // The close button is an icon alone; without a label a screen reader
        // announces only "button". A dialog may still pass a more specific one.
        closeButtonProps: { "aria-label": "Close" }
      }
    },
    Tooltip: {
      defaultProps: {
        transitionProps: { duration: 150 }
      }
    },
    // The app's own Select and MultiSelect, in components/ui/Pickers, also
    // mark the field as a combobox; a theme default can't.
    Select: {
      defaultProps: { clearButtonProps: pickerClearButtonProps() }
    },
    MultiSelect: {
      defaultProps: { clearButtonProps: pickerClearButtonProps() }
    },
    TagsInput: {
      defaultProps: { clearButtonProps: pickerClearButtonProps() }
    },
    Popover: {
      defaultProps: {
        shadow: "lg",
        transitionProps: { duration: 180 }
      }
    },
    Menu: {
      defaultProps: {
        shadow: "lg",
        transitionProps: { duration: 180 }
      }
    },
    // The chosen segment was a white pill on a light grey track, 1.1:1; the
    // outline in the brand color gives it 3:1 or more, as selected cards have.
    SegmentedControl: {
      styles: {
        indicator: { boxShadow: "inset 0 0 0 1px var(--rs-brand-600), var(--sc-shadow, none)" }
      }
    },
    Notification: {
      defaultProps: {
        radius: "md",
        closeButtonProps: { "aria-label": "Dismiss notification" }
      },
      styles: {
        root: { boxShadow: "var(--rs-shadow-overlay)" }
      }
    }
  }
});

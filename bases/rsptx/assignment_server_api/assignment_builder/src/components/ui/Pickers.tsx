/* eslint-disable no-restricted-imports -- the one place that wraps them */
import {
  Autocomplete as MantineAutocomplete,
  AutocompleteProps,
  MultiSelect as MantineMultiSelect,
  MultiSelectProps,
  Select as MantineSelect,
  SelectProps
} from "@mantine/core";
/* eslint-enable no-restricted-imports */
import { useMergedRef } from "@mantine/hooks";
import { ForwardedRef, forwardRef, useLayoutEffect, useRef, useState } from "react";

/**
 * Marks the field a picker types into as a combobox that says whether its list
 * is open.
 *
 * Mantine gives the field no role, so a screen reader announced a plain text
 * field rather than one that opens a list to choose from. A combobox must also
 * say whether its list is open, and Mantine says so only while it is open: it
 * drops the attribute when the list closes. This sets the attribute itself,
 * from the dropdown's own open and close events. Mantine leaves the attribute
 * unset by default, so React never changes it after this does.
 */
const useComboboxField = <T extends HTMLElement>(
  ref: ForwardedRef<T>,
  onDropdownOpen?: () => void,
  onDropdownClose?: () => void
) => {
  const fieldRef = useRef<T>(null);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    fieldRef.current?.setAttribute("aria-expanded", String(expanded));
  });

  return {
    ref: useMergedRef(ref, fieldRef),
    role: "combobox",
    onDropdownOpen: () => {
      setExpanded(true);
      onDropdownOpen?.();
    },
    onDropdownClose: () => {
      setExpanded(false);
      onDropdownClose?.();
    }
  };
};

/** Mantine's Select, its field marked as a combobox. The app uses it in place of Mantine's. */
export const Select = forwardRef<HTMLInputElement, SelectProps>(function Select(
  { onDropdownOpen, onDropdownClose, ...props },
  ref
) {
  const combobox = useComboboxField(ref, onDropdownOpen, onDropdownClose);

  return <MantineSelect {...props} {...combobox} />;
});

/** Mantine's Autocomplete, its field marked as a combobox. The app uses it in place of Mantine's. */
export const Autocomplete = forwardRef<HTMLInputElement, AutocompleteProps>(function Autocomplete(
  { onDropdownOpen, onDropdownClose, ...props },
  ref
) {
  const combobox = useComboboxField(ref, onDropdownOpen, onDropdownClose);

  return <MantineAutocomplete {...props} {...combobox} />;
});

/** Mantine's MultiSelect, its field marked as a combobox. The app uses it in place of Mantine's. */
export const MultiSelect = forwardRef<HTMLInputElement, MultiSelectProps>(function MultiSelect(
  { onDropdownOpen, onDropdownClose, ...props },
  ref
) {
  const combobox = useComboboxField(ref, onDropdownOpen, onDropdownClose);

  return <MantineMultiSelect {...props} {...combobox} />;
});

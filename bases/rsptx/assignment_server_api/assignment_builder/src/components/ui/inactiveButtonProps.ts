/**
 * Makes a busy button, or one with nothing to do, look and read as disabled
 * while it keeps keyboard focus: a disabled button would drop focus to the
 * page the moment it turned disabled. Its click handler ignores presses
 * meanwhile.
 */
export const inactiveButtonProps = (inactive: boolean) => ({
  "data-disabled": inactive || undefined,
  "aria-disabled": inactive || undefined
});

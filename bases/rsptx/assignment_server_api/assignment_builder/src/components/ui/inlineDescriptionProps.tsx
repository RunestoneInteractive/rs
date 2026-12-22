import { ReactNode } from "react";

/**
 * Mantine's Checkbox and Switch show a description under their label without
 * tying it to the input, so a screen reader skips it. These props tie it.
 */
export const inlineDescriptionProps = (id: string, description: ReactNode) => ({
  description: <span id={id}>{description}</span>,
  "aria-describedby": id
});

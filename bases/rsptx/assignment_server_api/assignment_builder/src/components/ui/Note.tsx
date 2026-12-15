import { MantineColor } from "@mantine/core";
import { CSSProperties, ReactNode } from "react";

import styles from "./Note.module.css";

interface NoteProps {
  color?: MantineColor;
  children: ReactNode;
}

/**
 * Information that sits in a dialog or form, styled like a light Mantine
 * Alert. Mantine's Alert always has role="alert", which a screen reader
 * announces as soon as it appears; a note is only read in its turn.
 */
export const Note = ({ color = "blue", children }: NoteProps) => (
  <div
    className={styles.note}
    style={{ "--note-bg": `var(--mantine-color-${color}-light)` } as CSSProperties}
  >
    {children}
  </div>
);

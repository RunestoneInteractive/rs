import { VisuallyHidden } from "@mantine/core";
import { ReactNode, useEffect, useState } from "react";

type Politeness = "polite" | "assertive";

/**
 * How long focus must stay put before a message is spoken. Moving focus stops
 * a screen reader's speech, and an action such as a delete often moves focus
 * just after its message arrives.
 */
export const ANNOUNCEMENT_SETTLE_DELAY = 500;

let deliver: ((message: ReactNode, politeness: Politeness) => void) | null = null;

/** Speaks a message through the page's live regions, once focus settles. */
export const announce = (message: ReactNode, politeness: Politeness = "polite") => {
  deliver?.(message, politeness);
};

type Messages = Record<Politeness, ReactNode>;

const NO_MESSAGES: Messages = { polite: null, assertive: null };

/**
 * The page's live regions, mounted once with the app. Screen readers skip a
 * live region that arrives with its text already in it, as a toast does.
 */
export const Announcer = () => {
  const [spoken, setSpoken] = useState<Messages>(NO_MESSAGES);

  useEffect(() => {
    let pending: Messages = NO_MESSAGES;
    let timer: number | undefined;

    const speak = () => {
      setSpoken(pending);
      pending = NO_MESSAGES;
    };
    const waitForFocusToSettle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(speak, ANNOUNCEMENT_SETTLE_DELAY);
    };
    const handleFocusIn = () => {
      if (pending.polite || pending.assertive) {
        waitForFocusToSettle();
      }
    };

    deliver = (message, politeness) => {
      pending = { ...pending, [politeness]: message };
      // Emptied at once, so a message given twice in a row is spoken twice.
      setSpoken(NO_MESSAGES);
      waitForFocusToSettle();
    };
    document.addEventListener("focusin", handleFocusIn);

    return () => {
      deliver = null;
      window.clearTimeout(timer);
      document.removeEventListener("focusin", handleFocusIn);
    };
  }, []);

  return (
    <>
      <VisuallyHidden role="status" aria-atomic="true">
        {spoken.polite}
      </VisuallyHidden>
      <VisuallyHidden role="alert" aria-atomic="true">
        {spoken.assertive}
      </VisuallyHidden>
    </>
  );
};

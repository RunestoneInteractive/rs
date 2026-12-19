import { announce } from "@/components/ui/Announcer";

/**
 * Starting a connection only shows target buttons, and making one only draws
 * a line, so both are spoken.
 */
export const announceConnectionStarted = (source: string) =>
  announce(`Connecting ${source}. Choose an item in the other column, or press Escape to cancel.`);

export const announceConnectionMade = (source: string, target: string) =>
  announce(`Connected ${source} to ${target}.`);

/**
 * Completing or refusing a connection removes the target buttons, and focus
 * with them, so focus goes back to the handle the connection started from.
 */
export const refocusConnectHandle = (container: HTMLElement | null, sourceId: string) =>
  window.requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    container
      ?.querySelector<HTMLElement>(
        `[data-block-id="${CSS.escape(sourceId)}"] [data-connect-handle]`
      )
      ?.focus();
  });

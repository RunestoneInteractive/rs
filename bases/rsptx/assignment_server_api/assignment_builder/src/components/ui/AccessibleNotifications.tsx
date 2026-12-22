import { VisuallyHidden } from "@mantine/core";
import { Notifications, type NotificationsProps } from "@mantine/notifications";
import { isValidElement, type ReactElement, type ReactNode, useEffect, useState } from "react";

const ANNOUNCEMENT_EVENT = "runestone-notification-announcement";
const ANNOUNCEMENT_DELAY_MS = 100;

const textFromNode = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textFromNode).filter(Boolean).join(" ");
  if (isValidElement(node)) {
    return textFromNode((node as ReactElement<{ children?: ReactNode }>).props.children);
  }
  return "";
};

export const announceNotification = (message: ReactNode): void => {
  const text = textFromNode(message).replace(/\s+/g, " ").trim();

  if (text) {
    window.dispatchEvent(new CustomEvent(ANNOUNCEMENT_EVENT, { detail: text }));
  }
};

export const AccessibleNotifications = (props: NotificationsProps) => {
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    let timer: number | undefined;
    const handleAnnouncement = (event: Event) => {
      window.clearTimeout(timer);
      setAnnouncement("");
      timer = window.setTimeout(() => {
        setAnnouncement((event as CustomEvent<string>).detail);
      }, ANNOUNCEMENT_DELAY_MS);
    };

    window.addEventListener(ANNOUNCEMENT_EVENT, handleAnnouncement);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(ANNOUNCEMENT_EVENT, handleAnnouncement);
    };
  }, []);

  return (
    <>
      <VisuallyHidden aria-live="polite" aria-atomic="true" data-notification-announcer>
        {announcement}
      </VisuallyHidden>
      <Notifications {...props} />
    </>
  );
};

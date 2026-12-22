import { notifications, NotificationData } from "@mantine/notifications";

import { announce } from "./Announcer";
import { Icon } from "./Icon";

type NotifyInput = string | (Omit<NotificationData, "color"> & { color?: string });

const toData = (input: NotifyInput, defaults: Partial<NotificationData>): NotificationData => {
  if (typeof input === "string") {
    return { ...defaults, message: input };
  }
  return { ...defaults, ...input };
};

/**
 * A toast is added to the page with its text already in it, which screen
 * readers skip in a live region, so the Announcer speaks it instead and the
 * toast itself is not a live region.
 */
const NOT_LIVE = { role: "none" } as const;

const spokenText = ({ title, message }: NotificationData) => {
  if (!title) {
    return message;
  }
  const separator = typeof title === "string" && /[.!?]$/.test(title) ? " " : ". ";

  return (
    <>
      {title}
      {separator}
      {message}
    </>
  );
};

const showAndAnnounce = (
  data: NotificationData,
  politeness: "polite" | "assertive" = "polite"
): string => {
  announce(spokenText(data), politeness);
  return notifications.show(data) as string;
};

export const notify = {
  show: (input: NotifyInput): string =>
    showAndAnnounce(toData(input, { color: "brand", ...NOT_LIVE })),

  success: (input: NotifyInput): string =>
    showAndAnnounce(
      toData(input, { color: "teal", icon: <Icon name="check" size={16} />, ...NOT_LIVE })
    ),

  error: (input: NotifyInput): string =>
    showAndAnnounce(
      toData(input, {
        color: "red",
        icon: <Icon name="exclamation-triangle" size={16} />,
        autoClose: false,
        ...NOT_LIVE
      }),
      "assertive"
    ),

  info: (input: NotifyInput): string =>
    showAndAnnounce(
      toData(input, { color: "blue", icon: <Icon name="info-circle" size={16} />, ...NOT_LIVE })
    ),

  update: (id: string, input: NotifyInput): void => {
    const data = toData(input, { color: "brand", ...NOT_LIVE });

    announce(spokenText(data));
    notifications.update({ id, ...data });
  },

  hide: (id: string): void => {
    notifications.hide(id);
  },

  clean: (): void => {
    notifications.clean();
  }
};

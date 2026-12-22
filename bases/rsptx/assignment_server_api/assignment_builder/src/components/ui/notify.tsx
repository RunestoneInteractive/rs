import { notifications, NotificationData } from "@mantine/notifications";

import { announceNotification } from "./AccessibleNotifications";
import { Icon } from "./Icon";

type NotifyInput = string | (Omit<NotificationData, "color"> & { color?: string });

const toData = (input: NotifyInput, defaults: Partial<NotificationData>): NotificationData => {
  if (typeof input === "string") {
    return { ...defaults, message: input };
  }
  return { ...defaults, ...input };
};

const POLITE_VISUAL_NOTIFICATION = { role: "group" } as const;

const showPolite = (input: NotifyInput, defaults: Partial<NotificationData>): string => {
  const data = toData(input, { ...defaults, ...POLITE_VISUAL_NOTIFICATION });
  const id = notifications.show(data) as string;

  announceNotification(data.message);
  return id;
};

export const notify = {
  show: (input: NotifyInput): string => showPolite(input, { color: "brand" }),

  success: (input: NotifyInput): string =>
    showPolite(input, { color: "teal", icon: <Icon name="check" size={16} /> }),

  error: (input: NotifyInput): string =>
    notifications.show(
      toData(input, {
        color: "red",
        icon: <Icon name="exclamation-triangle" size={16} />,
        autoClose: false
      })
    ) as string,

  info: (input: NotifyInput): string =>
    showPolite(input, { color: "blue", icon: <Icon name="info-circle" size={16} /> }),

  update: (id: string, input: NotifyInput): void => {
    const data = toData(input, { color: "brand" });

    notifications.update({ id, ...data });
    announceNotification(data.message);
  },

  hide: (id: string): void => {
    notifications.hide(id);
  },

  clean: (): void => {
    notifications.clean();
  }
};

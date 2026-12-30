import NotificationDB from "../models/Notification";
import { isRabbitMqEnabled, publishEvent } from "../config/rabbitmq";
import { errorName, logger } from "./logger";

const RETRY_INTERVAL_MS = 5000;

const sendPendingEvents = async (): Promise<void> => {
  for (;;) {
    const notification = await NotificationDB.findOne({ "pendingEvents.eventId": { $exists: true } })
      .sort({ updatedAt: 1 }).select("+pendingEvents +user");
    if (!notification) return;
    for (const { eventId, occurredAt, requestId } of notification.pendingEvents) {
      await publishEvent("notification.created", eventId, {
        eventId, type: "notification.created", occurredAt, notificationId: notification._id, userId: notification.user,
      }, requestId);
      await NotificationDB.updateOne({ _id: notification._id }, { $pull: { pendingEvents: { eventId } } }, { timestamps: false });
    }
  }
};

let sending: Promise<void> | undefined;

export const dispatchNotificationEvents = (): Promise<void> => {
  if (!isRabbitMqEnabled()) return Promise.resolve();
  sending ??= sendPendingEvents()
    .catch((error: unknown) => {
      logger.error({ reason: errorName(error) }, "Notification events delayed");
    })
    .finally(() => { sending = undefined; });
  return sending;
};

export const startNotificationEventRetries = (): NodeJS.Timeout =>
  setInterval(() => void dispatchNotificationEvents(), RETRY_INTERVAL_MS);

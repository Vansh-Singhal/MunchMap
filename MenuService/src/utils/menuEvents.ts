import { randomUUID } from "node:crypto";
import MenuDB, { MenuEvent } from "../models/Menu";
import { isRabbitMqEnabled, publishEvent } from "../config/rabbitmq";
import { clearMenuPages } from "./menuPages";
import { errorName, getRequestId, logger } from "./logger";

const RETRY_INTERVAL_MS = 5000;

export const menuEvent = (type: MenuEvent["type"]): MenuEvent => ({
  eventId: randomUUID(), type, occurredAt: new Date(), requestId: getRequestId(),
});

const sendPendingEvents = async (): Promise<void> => {
  for (;;) {
    const menu = await MenuDB.findOne({ "pendingEvents.eventId": { $exists: true } })
      .sort({ updatedAt: 1 }).select("+pendingEvents");
    if (!menu) return;
    await clearMenuPages(menu.vendor.toString(), menu.id);
    for (const { eventId, type, occurredAt, requestId } of menu.pendingEvents) {
      await publishEvent(`menu.${type}`, eventId, {
        eventId, type: `menu.${type}`, occurredAt, menuItemId: menu._id, vendorId: menu.vendor,
      }, requestId);
      await MenuDB.updateOne({ _id: menu._id }, { $pull: { pendingEvents: { eventId } } }, { timestamps: false });
    }
  }
};

let sending: Promise<void> | undefined;

export const dispatchMenuEvents = (): Promise<void> => {
  if (!isRabbitMqEnabled()) return Promise.resolve();
  sending ??= sendPendingEvents()
    .catch((error: unknown) => {
      logger.error({ reason: errorName(error) }, "Menu events delayed");
    })
    .finally(() => { sending = undefined; });
  return sending;
};

export const startMenuEventRetries = (): NodeJS.Timeout =>
  setInterval(() => void dispatchMenuEvents(), RETRY_INTERVAL_MS);

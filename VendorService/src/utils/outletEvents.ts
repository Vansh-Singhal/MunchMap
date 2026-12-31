import { randomUUID } from "node:crypto";
import VendorDB, { OutletEvent } from "../models/Vendor";
import { isRabbitMqEnabled, publishEvent } from "../config/rabbitmq";
import { clearOutletPages } from "./outletPages";
import { errorName, getRequestId, logger } from "./logger";

const RETRY_INTERVAL_MS = 5000;

export const outletEvent = (type: OutletEvent["type"]): OutletEvent => ({
  eventId: randomUUID(), type, occurredAt: new Date(), requestId: getRequestId(),
});

const sendPendingEvents = async (): Promise<void> => {
  for (;;) {
    const outlet = await VendorDB.findOne({ "pendingEvents.eventId": { $exists: true } })
      .sort({ updatedAt: 1 }).select("+pendingEvents");
    if (!outlet) return;
    await clearOutletPages(outlet.id);
    for (const { eventId, type, occurredAt, requestId } of outlet.pendingEvents) {
      await publishEvent(`outlet.${type}`, eventId, {
        eventId, type: `outlet.${type}`, occurredAt, vendorId: outlet._id,
      }, requestId);
      await VendorDB.updateOne({ _id: outlet._id }, { $pull: { pendingEvents: { eventId } } }, { timestamps: false });
    }
  }
};

let sending: Promise<void> | undefined;

export const dispatchOutletEvents = (): Promise<void> => {
  if (!isRabbitMqEnabled()) return Promise.resolve();
  sending ??= sendPendingEvents()
    .catch((error: unknown) => {
      logger.error({ reason: errorName(error) }, "Outlet events delayed");
    })
    .finally(() => { sending = undefined; });
  return sending;
};

export const startOutletEventRetries = (): NodeJS.Timeout =>
  setInterval(() => void dispatchOutletEvents(), RETRY_INTERVAL_MS);

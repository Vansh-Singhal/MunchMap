import { randomUUID } from "node:crypto";
import UserDB, { AccountEvent } from "../models/User";
import { isRabbitMqEnabled, publishEvent } from "../config/rabbitmq";
import { revokeLogins } from "./loginRevocation";
import { errorName, getRequestId, logger } from "./logger";

const RETRY_INTERVAL_MS = 5000;

export const accountEvent = (type: AccountEvent["type"]): AccountEvent => ({
  eventId: randomUUID(), type, occurredAt: new Date(), requestId: getRequestId(),
});

const sendPendingEvents = async (): Promise<void> => {
  for (;;) {
    const account = await UserDB.findOne({ "pendingEvents.eventId": { $exists: true } })
      .sort({ updatedAt: 1 }).select("+pendingEvents").setOptions({ includeDeleted: true });
    if (!account) {
      await UserDB.deleteMany({ deletedAt: { $ne: null }, "pendingEvents.0": { $exists: false } });
      return;
    }
    for (const { eventId, type, occurredAt, requestId } of account.pendingEvents) {
      await revokeLogins(account.id, occurredAt);
      await publishEvent(`user.${type}`, eventId, {
        eventId, type: `user.${type}`, occurredAt, userId: account._id, role: account.role,
      }, requestId);
      await UserDB.updateOne({ _id: account._id }, { $pull: { pendingEvents: { eventId } } }, { timestamps: false });
    }
  }
};

let sending: Promise<void> | undefined;

export const dispatchAccountEvents = (): Promise<void> => {
  if (!isRabbitMqEnabled()) return Promise.resolve();
  sending ??= sendPendingEvents()
    .catch((error: unknown) => {
      logger.error({ reason: errorName(error) }, "Account events delayed");
    })
    .finally(() => { sending = undefined; });
  return sending;
};

export const startAccountEventRetries = (): NodeJS.Timeout =>
  setInterval(() => void dispatchAccountEvents(), RETRY_INTERVAL_MS);

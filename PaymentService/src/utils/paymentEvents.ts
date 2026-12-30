import { randomUUID } from "node:crypto";
import PaymentDB, { PaymentEvent } from "../models/Payment";
import { isRabbitMqEnabled, publishEvent } from "../config/rabbitmq";
import { errorName, getRequestId, logger } from "./logger";

const RETRY_INTERVAL_MS = 5000;

export const paymentEvent = (
  type: PaymentEvent["type"], amountPaise: number, requestId = getRequestId()
): PaymentEvent => ({
  eventId: randomUUID(), type, amountPaise, occurredAt: new Date(), requestId,
});

const sendPendingEvents = async (): Promise<void> => {
  for (;;) {
    const payment = await PaymentDB.findOne({ "pendingEvents.eventId": { $exists: true } })
      .sort({ updatedAt: 1 }).select("+pendingEvents");
    if (!payment) return;
    for (const { eventId, type, amountPaise, occurredAt, requestId } of payment.pendingEvents) {
      await publishEvent(`payment.${type}`, eventId, {
        eventId, type: `payment.${type}`, occurredAt, amountPaise,
        paymentId: payment._id, orderId: payment.order, userId: payment.user,
      }, requestId);
      await PaymentDB.updateOne({ _id: payment._id }, { $pull: { pendingEvents: { eventId } } }, { timestamps: false });
    }
  }
};

let sending: Promise<void> | undefined;

export const dispatchPaymentEvents = (): Promise<void> => {
  if (!isRabbitMqEnabled()) return Promise.resolve();
  sending ??= sendPendingEvents()
    .catch((error: unknown) => {
      logger.error({ reason: errorName(error) }, "Payment events delayed");
    })
    .finally(() => { sending = undefined; });
  return sending;
};

export const startPaymentEventRetries = (): NodeJS.Timeout =>
  setInterval(() => void dispatchPaymentEvents(), RETRY_INTERVAL_MS);

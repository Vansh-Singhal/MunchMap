import { randomUUID } from "node:crypto";
import OrderDB, { Canceller, OrderStatus, PendingOrderEvent } from "../models/Order";
import { isRabbitMqEnabled, publishEvent } from "../config/rabbitmq";

const RETRY_INTERVAL_MS = 5000;

export const orderEvent = (status: OrderStatus, cancelledBy?: Canceller): PendingOrderEvent => ({
  eventId: randomUUID(), type: status === "pending" ? "created" : status, status, occurredAt: new Date(),
  ...(cancelledBy ? { cancelledBy } : {}),
});

export const paymentRejectedEvent = (status: OrderStatus): PendingOrderEvent => ({
  eventId: randomUUID(), type: "payment_rejected", status, occurredAt: new Date(),
});

const sendPendingEvents = async (): Promise<void> => {
  for (;;) {
    const order = await OrderDB.findOne({ "pendingEvents.eventId": { $exists: true } })
      .sort({ updatedAt: 1 }).select("+pendingEvents");
    if (!order) return;
    for (const { eventId, type, status, cancelledBy, occurredAt } of order.pendingEvents) {
      await publishEvent(`order.${type}`, eventId, {
        eventId, type: `order.${type}`, occurredAt, status, cancelledBy,
        orderId: order._id, orderNumber: order.orderNumber, dailyNumber: order.dailyNumber,
        outletName: order.outletName, confirmed: Boolean(order.confirmedAt), userId: order.user, vendorId: order.vendor,
      });
      await OrderDB.updateOne({ _id: order._id }, { $pull: { pendingEvents: { eventId } } }, { timestamps: false });
    }
  }
};

let sending: Promise<void> | undefined;

export const dispatchOrderEvents = (): Promise<void> => {
  if (!isRabbitMqEnabled()) return Promise.resolve();
  sending ??= sendPendingEvents()
    .catch((error: unknown) => {
      console.error("Order events delayed", error instanceof Error ? error.name : "Unknown error");
    })
    .finally(() => { sending = undefined; });
  return sending;
};

export const startOrderEventRetries = (): NodeJS.Timeout =>
  setInterval(() => void dispatchOrderEvents(), RETRY_INTERVAL_MS);

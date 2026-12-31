import OrderDB, { Canceller, OrderStatus } from "../models/Order";
import { orderChangeSchema } from "../types/events";
import { dispatchOrderEvents, orderEvent, paymentRejectedEvent } from "../utils/orderEvents";
import { logger } from "../utils/logger";

const cancelOpenOrders = async (
  owner: { user: string } | { vendor: string }, open: OrderStatus[], cancelledBy: Canceller
): Promise<void> => {
  while (await OrderDB.findOneAndUpdate({ ...owner, status: { $in: open } },
    { $set: { status: "cancelled" }, $push: { pendingEvents: orderEvent("cancelled", cancelledBy) } }));
  void dispatchOrderEvents();
};

const confirmPaidOrder = async (orderId: string, amountPaise: number): Promise<void> => {
  const confirmed = await OrderDB.findOneAndUpdate({ _id: orderId, status: "pending", totalPaise: amountPaise },
    { $set: { status: "confirmed", confirmedAt: new Date() }, $push: { pendingEvents: orderEvent("confirmed") } });
  if (!confirmed) {
    const order = await OrderDB.findById(orderId).select("status confirmedAt");
    if (!order) throw new Error("Paid order not found");
    if (order.confirmedAt) return;
    logger.error({ orderId, status: order.status }, "Payment rejected");
    await OrderDB.updateOne({ _id: orderId }, { $push: { pendingEvents: paymentRejectedEvent(order.status) } });
  }
  void dispatchOrderEvents();
};

export const handleEvent = async (value: unknown): Promise<void> => {
  const event = orderChangeSchema.parse(value);
  if (event.type === "payment.succeeded") return confirmPaidOrder(event.orderId, event.amountPaise);
  if (event.type === "user.deleted") {
    return cancelOpenOrders({ user: event.userId }, ["pending", "confirmed"], "student");
  }
  return cancelOpenOrders({ vendor: event.vendorId }, ["pending", "confirmed", "accepted"], "vendor");
};

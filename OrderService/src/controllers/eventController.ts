import OrderDB, { Canceller, OrderStatus } from "../models/Order";
import { accountEventSchema } from "../types/events";
import { dispatchOrderEvents, orderEvent } from "../utils/orderEvents";

const cancelOpenOrders = async (
  owner: { user: string } | { vendor: string }, open: OrderStatus[], cancelledBy: Canceller
): Promise<void> => {
  while (await OrderDB.findOneAndUpdate({ ...owner, status: { $in: open } },
    { $set: { status: "cancelled" }, $push: { pendingEvents: orderEvent("cancelled", cancelledBy) } }));
  void dispatchOrderEvents();
};

export const handleRemoval = async (value: unknown): Promise<void> => {
  const event = accountEventSchema.parse(value);
  if (event.type === "user.deleted") {
    return cancelOpenOrders({ user: event.userId }, ["pending", "confirmed"], "student");
  }
  return cancelOpenOrders({ vendor: event.vendorId }, ["pending", "confirmed", "accepted"], "vendor");
};

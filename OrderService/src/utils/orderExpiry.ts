import OrderDB from "../models/Order";
import { getPaymentMinutes } from "./config";
import { dispatchOrderEvents, orderEvent } from "./orderEvents";
import { errorName, logger } from "./logger";

const CHECK_INTERVAL_MS = 30 * 1000;
const graceMinutes = 5;

export const expireUnpaidOrders = async (): Promise<void> => {
  const oldest = new Date(Date.now() - (getPaymentMinutes() + graceMinutes) * 60 * 1000);
  while (await OrderDB.findOneAndUpdate({ status: "pending", createdAt: { $lt: oldest } },
    { $set: { status: "cancelled" }, $push: { pendingEvents: orderEvent("cancelled", "system") } }));
  void dispatchOrderEvents();
};

export const startOrderExpiry = (): NodeJS.Timeout => setInterval(() => {
  expireUnpaidOrders().catch((error: unknown) => {
    logger.error({ reason: errorName(error) }, "Unpaid orders not checked");
  });
}, CHECK_INTERVAL_MS);

import OrderDB from "../models/Order";
import { getPaymentMinutes } from "./config";
import { dispatchOrderEvents, orderEvent } from "./orderEvents";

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
    console.error("Unpaid orders not checked", error instanceof Error ? error.name : "Unknown error");
  });
}, CHECK_INTERVAL_MS);

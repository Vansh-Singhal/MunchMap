import PaymentDB, { Refund } from "../models/Payment";
import { Capture } from "../types/provider";
import { dispatchPaymentEvents, paymentEvent } from "./paymentEvents";
import { sendRefunds } from "./refunds";
import { getRequestId, logger } from "./logger";

const refundOf = ({ providerPaymentId, amountPaise }: Capture): Refund =>
  ({ providerPaymentId, amountPaise, status: "pending", attempts: 0, nextAttemptAt: new Date(), requestId: getRequestId() });

export const recordCapture = async (providerOrderId: string, capture: Capture): Promise<void> => {
  const { providerPaymentId, amountPaise } = capture;
  const isNew = { providerOrderId, "captures.providerPaymentId": { $ne: providerPaymentId } };
  const save = { $push: { captures: { providerPaymentId, amountPaise } }, $unset: { nextCheckAt: 1 as const } };

  const accepted = await PaymentDB.findOneAndUpdate(
    { ...isNew, status: "created", orderClosed: { $ne: true }, amountPaise },
    { ...save, $set: { status: "succeeded" },
      $push: { ...save.$push, pendingEvents: paymentEvent("succeeded", amountPaise) } });
  if (accepted) {
    void dispatchPaymentEvents();
    return;
  }
  const late = await PaymentDB.findOneAndUpdate({ ...isNew, status: "created", orderClosed: true },
    { ...save, $set: { status: "refunding" }, $push: { ...save.$push, refunds: refundOf(capture) } });
  if (late) {
    void sendRefunds();
    return;
  }
  const mismatch = await PaymentDB.findOneAndUpdate({ ...isNew, status: "created" }, { ...save, $set: { status: "review" } });
  if (mismatch) {
    logger.error({ paymentId: mismatch.id }, "Payment needs review: wrong amount");
    return;
  }
  const extra = await PaymentDB.findOneAndUpdate(isNew,
    { ...save, $push: { ...save.$push, refunds: refundOf(capture) } });
  if (extra) {
    logger.error({ paymentId: extra.id }, "Order paid twice; returning the second payment");
    void sendRefunds();
  }
};

export const refundOrder = async (orderId: string): Promise<void> => {
  const closed = await PaymentDB.findOneAndUpdate({ order: orderId, status: "created" }, { $set: { orderClosed: true } });
  if (closed) return;
  const payment = await PaymentDB.findOne({ order: orderId, status: { $in: ["succeeded", "review"] } });
  const capture = payment?.captures[0];
  if (!payment || !capture) return;
  await PaymentDB.updateOne({ _id: payment._id, status: { $in: ["succeeded", "review"] } },
    { $set: { status: "refunding" }, $push: { refunds: refundOf(capture) } });
  void sendRefunds();
};

import PaymentDB from "../models/Payment";
import { getProvider } from "../providers";
import { ProviderError } from "../types/provider";
import { dispatchPaymentEvents, paymentEvent } from "./paymentEvents";

const SEND_INTERVAL_MS = 10 * 1000;
const claimMs = 60 * 1000;
const maxAttempts = 24;

const sendDueRefunds = async (): Promise<void> => {
  const provider = getProvider();
  for (;;) {
    const now = new Date();
    const claimed = await PaymentDB.findOneAndUpdate(
      { provider: provider.name, refunds: { $elemMatch: { status: "pending", nextAttemptAt: { $lte: now } } } },
      { $set: { "refunds.$.nextAttemptAt": new Date(now.getTime() + claimMs) }, $inc: { "refunds.$.attempts": 1 } },
      { returnDocument: "before", timestamps: false });
    const refund = claimed?.refunds.find(({ status, nextAttemptAt }) => status === "pending" && nextAttemptAt && nextAttemptAt <= now);
    if (!claimed || !refund) return;
    const { providerPaymentId, amountPaise } = refund, attempts = refund.attempts + 1;
    const wholeOrder = claimed.captures[0]?.providerPaymentId === providerPaymentId;
    const pending = { _id: claimed._id, refunds: { $elemMatch: { providerPaymentId, status: "pending" } } };
    try {
      const refundId = await provider.refund({ providerPaymentId, amountPaise }, `refund-${claimed.id}-${providerPaymentId}`);
      await PaymentDB.updateOne(pending, {
        $set: { "refunds.$.status": "sent", "refunds.$.refundId": refundId, ...(wholeOrder ? { status: "refunded" } : {}) },
        $unset: { "refunds.$.nextAttemptAt": 1 }, $push: { pendingEvents: paymentEvent("refunded", amountPaise) },
      });
      void dispatchPaymentEvents();
    } catch (error: unknown) {
      const giveUp = (error instanceof ProviderError && error.permanent) || attempts >= maxAttempts;
      console.error(giveUp ? "Refund needs attention" : "Refund delayed", claimed.id);
      await PaymentDB.updateOne(pending, giveUp
        ? { $set: { "refunds.$.status": "failed", ...(wholeOrder ? { status: "refund_failed" } : {}) },
          $unset: { "refunds.$.nextAttemptAt": 1 } }
        : { $set: { "refunds.$.nextAttemptAt": new Date(Date.now() + Math.min(30 * 1000 * 2 ** (attempts - 1), 60 * 60 * 1000)) } });
    }
  }
};

export const markRefundFailed = async (providerPaymentId: string): Promise<void> => {
  const failed = await PaymentDB.findOneAndUpdate(
    { refunds: { $elemMatch: { providerPaymentId, status: "sent" } } },
    { $set: { "refunds.$.status": "failed" } });
  if (!failed) return;
  console.error("Refund needs attention", failed.id);
  await PaymentDB.updateOne({ _id: failed._id, "captures.0.providerPaymentId": providerPaymentId },
    { $set: { status: "refund_failed" } });
};

let sending: Promise<void> | undefined;

export const sendRefunds = (): Promise<void> => {
  sending ??= sendDueRefunds()
    .catch((error: unknown) => {
      console.error("Refunds delayed", error instanceof Error ? error.name : "Unknown error");
    })
    .finally(() => { sending = undefined; });
  return sending;
};

export const startRefundRetries = (): NodeJS.Timeout => setInterval(() => void sendRefunds(), SEND_INTERVAL_MS);

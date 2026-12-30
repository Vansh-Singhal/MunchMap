import PaymentDB from "../models/Payment";
import { getProvider } from "../providers";
import { recordCapture } from "./captures";

const CHECK_INTERVAL_MS = 30 * 1000;
const firstCheckMs = 60 * 1000;
const lastCheckMs = 24 * 60 * 60 * 1000;

export const firstCheckAt = (): Date => new Date(Date.now() + firstCheckMs);

export const checkMissedPayments = async (): Promise<void> => {
  const provider = getProvider();
  for (;;) {
    const payment = await PaymentDB.findOne({ provider: provider.name, status: "created", nextCheckAt: { $lte: new Date() } })
      .sort({ nextCheckAt: 1 });
    if (!payment) return;
    const delay = Math.min(firstCheckMs * 2 ** payment.checks, 60 * 60 * 1000);
    const finished = Date.now() - payment.createdAt.getTime() > lastCheckMs;
    await PaymentDB.updateOne({ _id: payment._id }, {
      $inc: { checks: 1 },
      ...(finished ? { $unset: { nextCheckAt: 1 } } : { $set: { nextCheckAt: new Date(Date.now() + delay) } }),
    }, { timestamps: false });
    if (!payment.providerOrderId) continue;
    try {
      for (const capture of await provider.findCaptures(payment.providerOrderId)) await recordCapture(payment.providerOrderId, capture);
    } catch (error: unknown) {
      console.error("Payment check delayed", error instanceof Error ? error.name : "Unknown error");
    }
  }
};

let checking: Promise<void> | undefined;

export const startPaymentChecks = (): NodeJS.Timeout => setInterval(() => {
  checking ??= checkMissedPayments()
    .catch((error: unknown) => {
      console.error("Payments not checked", error instanceof Error ? error.name : "Unknown error");
    })
    .finally(() => { checking = undefined; });
}, CHECK_INTERVAL_MS);

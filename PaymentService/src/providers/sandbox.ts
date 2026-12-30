import { randomBytes } from "node:crypto";
import SandboxPaymentDB from "../models/SandboxPayment";
import { Capture, PaymentProvider, ProviderError } from "../types/provider";

const sandboxId = (kind: string): string => `sandbox_${kind}_${randomBytes(10).toString("hex")}`;

export const createSandboxProvider = (): PaymentProvider => ({
  name: "sandbox", publicKey: "sandbox", webhookSecret: randomBytes(32).toString("hex"),
  createOrder: async () => sandboxId("order"),
  findCaptures: async (providerOrderId) => SandboxPaymentDB.find({ providerOrderId })
    .select("-_id providerPaymentId amountPaise").lean<Capture[]>(),
  refund: async ({ providerPaymentId }) => {
    await SandboxPaymentDB.updateOne({ providerPaymentId, refundId: { $exists: false } }, { $set: { refundId: sandboxId("refund") } });
    const payment = await SandboxPaymentDB.findOne({ providerPaymentId });
    if (!payment?.refundId) throw new ProviderError("Unknown sandbox payment", true);
    return payment.refundId;
  },
});

export const paySandboxOrder = async (providerOrderId: string, amountPaise: number): Promise<Capture> => {
  const capture = { providerPaymentId: sandboxId("payment"), amountPaise };
  await SandboxPaymentDB.create({ providerOrderId, ...capture });
  return capture;
};

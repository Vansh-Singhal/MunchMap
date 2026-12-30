import { randomBytes } from "node:crypto";
import { z } from "zod";
import { Capture, PaymentProvider, ProviderError } from "../types/provider";
import { getRazorpaySettings } from "../utils/config";

const orderSchema = z.object({ id: z.string().min(1) });
const refundSchema = z.object({ id: z.string().min(1) });
const paymentSchema = z.object({ amount: z.number().int(), amount_refunded: z.number().int().nullish() });
const paymentsSchema = z.object({
  items: z.array(z.object({ id: z.string(), amount: z.number().int(), status: z.string() })),
});

export const createRazorpayProvider = (baseUrl = "https://api.razorpay.com/v1"): PaymentProvider => {
  const { keyId, keySecret, webhookSecret } = getRazorpaySettings();
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;

  const call = async <T>(path: string, schema: z.ZodType<T>, body?: object, headers: Record<string, string> = {}): Promise<T> => {
    let response: Response;
    try {
      response = await fetch(baseUrl + path, {
        method: body ? "POST" : "GET", signal: AbortSignal.timeout(10000),
        headers: { Authorization: authorization, "Content-Type": "application/json", ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new ProviderError("Payment provider unreachable");
    }
    if (!response.ok) throw new ProviderError(`Payment provider answered ${response.status}`, response.status === 400);
    const result = schema.safeParse(await response.json().catch(() => undefined));
    if (!result.success) throw new ProviderError("Invalid payment provider response");
    return result.data;
  };

  const isRefunded = async ({ providerPaymentId, amountPaise }: Capture): Promise<boolean> => {
    const payment = await call(`/payments/${encodeURIComponent(providerPaymentId)}`, paymentSchema);
    return (payment.amount_refunded ?? 0) >= amountPaise;
  };

  return {
    name: "razorpay", publicKey: keyId, webhookSecret,
    createOrder: async (amountPaise, paymentId) => (await call("/orders", orderSchema, {
      amount: amountPaise, currency: "INR",
      // Razorpay refuses a receipt it has seen, so a retry needs a new one.
      receipt: `${paymentId}-${randomBytes(4).toString("hex")}`,
      payment: {
        capture: "automatic",
        capture_options: { automatic_expiry_period: 12, manual_expiry_period: 7200, refund_speed: "normal" },
      },
    })).id,
    findCaptures: async (providerOrderId) => {
      const { items } = await call(`/orders/${encodeURIComponent(providerOrderId)}/payments`, paymentsSchema);
      return items.filter(({ status }) => status === "captured")
        .map(({ id, amount }) => ({ providerPaymentId: id, amountPaise: amount }));
    },
    refund: async (capture, idempotencyKey) => {
      try {
        return (await call(`/payments/${encodeURIComponent(capture.providerPaymentId)}/refund`, refundSchema,
          { amount: capture.amountPaise, speed: "normal" }, { "X-Refund-Idempotency": idempotencyKey })).id;
      } catch (error: unknown) {
        if (error instanceof ProviderError && error.permanent && await isRefunded(capture)) return "already-refunded";
        throw error;
      }
    },
  };
};

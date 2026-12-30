import { createHmac, timingSafeEqual } from "node:crypto";
import { Request, Response } from "express";
import { getProvider } from "../providers";
import { webhookSchema } from "../types/paymentBody";
import { recordCapture } from "../utils/captures";
import { handleError, handlePaymentError } from "../utils/handleError";
import { markRefundFailed } from "../utils/refunds";

const handledEvents = ["payment.captured", "order.paid", "refund.failed"];

export const sign = (body: Buffer, secret: string): string => createHmac("sha256", secret).update(body).digest("hex");

const isSigned = (body: Buffer, signature: string | undefined): boolean => {
  const expected = Buffer.from(sign(body, getProvider().webhookSecret)), given = Buffer.from(signature ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
};

export const handleWebhook = async (body: Buffer, signature: string | undefined): Promise<"refused" | "ignored" | "done"> => {
  if (!isSigned(body, signature)) return "refused";
  const message: unknown = JSON.parse(body.toString());
  if (typeof message !== "object" || message === null || !("event" in message) ||
      typeof message.event !== "string" || !handledEvents.includes(message.event)) return "ignored";
  const webhook = webhookSchema.parse(message);
  if (webhook.event === "refund.failed") {
    await markRefundFailed(webhook.payload.refund.entity.payment_id);
  } else {
    const { id, order_id: providerOrderId, amount } = webhook.payload.payment.entity;
    await recordCapture(providerOrderId, { providerPaymentId: id, amountPaise: amount });
  }
  return "done";
};

export const receiveWebhook = async (req: Request, res: Response): Promise<Response> => {
  try {
    if (!Buffer.isBuffer(req.body)) return handleError(res, "Invalid webhook", 400);
    const result = await handleWebhook(req.body, req.get("X-Razorpay-Signature"));
    if (result === "refused") return handleError(res, "Invalid signature", 401);
    return res.status(200).json({ success: true, message: "Received" });
  } catch (error: unknown) {
    return handlePaymentError(res, error);
  }
};

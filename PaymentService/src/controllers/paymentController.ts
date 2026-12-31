import { Response } from "express";
import { QueryFilter } from "mongoose";
import PaymentDB, { Payment } from "../models/Payment";
import { getProvider } from "../providers";
import { paySandboxOrder } from "../providers/sandbox";
import { PaymentAuthRequest } from "../types/authRequest";
import { PaymentListQuery, StartPaymentBody } from "../types/paymentBody";
import { handleError, handlePaymentError, isDuplicateKey } from "../utils/handleError";
import { firstCheckAt } from "../utils/missedPayments";
import { fetchOwnOrder, PayableOrder } from "../utils/orderApi";
import { handleWebhook, sign } from "./webhookController";

const findOrCreatePayment = async (order: PayableOrder, user: string): Promise<Payment> => {
  const existing = await PaymentDB.findOne({ order: order._id });
  if (existing) return existing;
  try {
    return await PaymentDB.create({
      order: order._id, user, amountPaise: order.totalPaise, provider: getProvider().name, nextCheckAt: firstCheckAt(),
    });
  } catch (error: unknown) {
    const created = isDuplicateKey(error) && await PaymentDB.findOne({ order: order._id });
    if (created) return created;
    throw error;
  }
};

const providerOrderFor = async (payment: Payment): Promise<string | undefined> => {
  if (payment.providerOrderId) return payment.providerOrderId;
  const providerOrderId = await getProvider().createOrder(payment.amountPaise, payment._id.toString());
  await PaymentDB.updateOne({ _id: payment._id, providerOrderId: { $exists: false } }, { $set: { providerOrderId } });
  return (await PaymentDB.findById(payment._id))?.providerOrderId;
};

export const startPayment = async (
  req: PaymentAuthRequest<Record<string, string>, StartPaymentBody>, res: Response
): Promise<Response> => {
  if (!req.userId) return handleError(res, "Authentication required", 401);
  try {
    const order = await fetchOwnOrder(req.body.orderId, req.cookies.token);
    if (order.status !== "pending") return handleError(res, `Order is already ${order.status}`, 409);
    if (!order.paymentDueAt || order.paymentDueAt <= new Date()) return handleError(res, "The time to pay for this order has passed", 409);
    const payment = await findOrCreatePayment(order, req.userId), { name, publicKey } = getProvider();
    if (payment.status !== "created" || payment.provider !== name) return handleError(res, "This order was already paid for", 409);
    const providerOrderId = await providerOrderFor(payment);
    return res.status(200).json({ success: true, message: "Payment ready", checkout: {
      paymentId: payment._id, provider: name, publicKey, providerOrderId,
      amountPaise: payment.amountPaise, amount: payment.amountPaise / 100, currency: "INR",
    } });
  } catch (error: unknown) {
    return handlePaymentError(res, error);
  }
};

export const payInSandbox = async (
  req: PaymentAuthRequest<Record<string, string>, StartPaymentBody>, res: Response
): Promise<Response> => {
  const provider = getProvider();
  if (provider.name !== "sandbox") return handleError(res, "Not found", 404);
  try {
    const payment = await PaymentDB.findOne({ order: req.body.orderId, user: String(req.userId), provider: "sandbox" });
    if (!payment?.providerOrderId) return handleError(res, "Payment not found", 404);
    if (payment.status !== "created") return handleError(res, "This order was already paid for", 409);
    const { providerPaymentId, amountPaise } = await paySandboxOrder(payment.providerOrderId, payment.amountPaise);
    const body = Buffer.from(JSON.stringify({ event: "payment.captured", payload: { payment: { entity: {
      id: providerPaymentId, order_id: payment.providerOrderId, amount: amountPaise,
    } } } }));
    await handleWebhook(body, sign(body, provider.webhookSecret));
    return res.status(200).json({ success: true, message: "Sandbox payment made; no money moved" });
  } catch (error: unknown) {
    return handlePaymentError(res, error);
  }
};

export const getPaymentForOrder = async (
  req: PaymentAuthRequest<{ orderId: string }>, res: Response
): Promise<Response> => {
  try {
    const payment = await PaymentDB.findOne({
      order: req.params.orderId, ...(req.role === "admin" ? {} : { user: String(req.userId) }),
    });
    if (!payment) return handleError(res, "Payment not found", 404);
    return res.status(200).json({ success: true, message: "Payment retrieved successfully", payment });
  } catch (error: unknown) {
    return handlePaymentError(res, error);
  }
};

export const getAllPayments = async (_: PaymentAuthRequest, res: Response): Promise<Response> => {
  try {
    const { offset, limit, status }: PaymentListQuery = res.locals.validatedQuery;
    // A failed refund of a second payment leaves the payment itself "succeeded".
    const filter: QueryFilter<Payment> = status === "refund_failed" ? { "refunds.status": "failed" } : status ? { status } : {};
    const [payments, total] = await Promise.all([
      PaymentDB.find(filter).sort({ _id: -1 }).skip(offset).limit(limit), PaymentDB.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, message: "Payments retrieved successfully",
      payments, total, offset, limit, count: payments.length });
  } catch (error: unknown) {
    return handlePaymentError(res, error);
  }
};

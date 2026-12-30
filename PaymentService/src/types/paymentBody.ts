import { z } from "zod";
import { paymentStatuses } from "../models/Payment";

const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid ID").toLowerCase();

export const startPaymentSchema = z.strictObject({ orderId: objectId });
export type StartPaymentBody = z.infer<typeof startPaymentSchema>;

export const orderIdSchema = z.strictObject({ orderId: objectId });

const integerQuery = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) => z.string().regex(/^(0|[1-9]\d*)$/)
  .transform(Number).pipe(z.number().int().min(minimum).max(maximum));

export const paymentListSchema = z.strictObject({
  offset: integerQuery(0).default(0), limit: integerQuery(1, 50).default(10), status: z.enum(paymentStatuses).optional(),
});
export type PaymentListQuery = z.infer<typeof paymentListSchema>;

const paymentEntity = z.object({
  entity: z.object({ id: z.string().min(1), order_id: z.string().min(1), amount: z.number().int() }),
});

export const webhookSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("payment.captured"), payload: z.object({ payment: paymentEntity }) }),
  z.object({ event: z.literal("order.paid"), payload: z.object({ payment: paymentEntity }) }),
  z.object({ event: z.literal("refund.failed"), payload: z.object({
    refund: z.object({ entity: z.object({ payment_id: z.string().min(1) }) }),
  }) }),
]);

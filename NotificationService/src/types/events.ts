import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const base = { eventId: z.string().min(1), occurredAt: z.coerce.date() };
const order = {
  ...base, orderId: objectId, userId: objectId, vendorId: objectId,
  dailyNumber: z.number().int(), outletName: z.string().default("the outlet"),
};

export const orderEventSchema = z.discriminatedUnion("type", [
  z.object({ ...order, type: z.literal("order.confirmed") }),
  z.object({ ...order, type: z.literal("order.accepted") }),
  z.object({ ...order, type: z.literal("order.completed") }),
  z.object({ ...order, type: z.literal("order.cancelled"), cancelledBy: z.enum(["student", "vendor", "system"]),
    confirmed: z.boolean() }),
]);

export const eventSchema = z.discriminatedUnion("type", [
  orderEventSchema,
  z.object({ ...base, type: z.literal("user.password_changed"), userId: objectId }),
  z.object({ ...base, type: z.literal("payment.refunded"), userId: objectId, orderId: objectId,
    amountPaise: z.number().int().positive() }),
  z.object({ ...base, type: z.literal("outlet.approved"), vendorId: objectId }),
  z.object({ ...base, type: z.literal("outlet.rejected"), vendorId: objectId }),
  z.object({ ...base, type: z.literal("user.deleted"), userId: objectId }),
]);

export type OrderEvent = z.infer<typeof orderEventSchema>;

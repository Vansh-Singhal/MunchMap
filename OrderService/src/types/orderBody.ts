import { z } from "zod";

const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid ID").toLowerCase();

export const createOrderSchema = z.strictObject({
  idempotencyKey: z.uuid("Send a new UUID for each checkout").toLowerCase(),
  vendorId: objectId,
  items: z.array(z.strictObject({
    menuItemId: objectId,
    quantity: z.number().int().min(1),
  })).min(1, "Order at least one item").max(50, "Order at most 50 different items")
    .refine((items) => new Set(items.map((item) => item.menuItemId)).size === items.length,
      "List each menu item once and use quantity"),
});

export type CreateOrderBody = z.infer<typeof createOrderSchema>;

const integerQuery = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) => z.string().regex(/^(0|[1-9]\d*)$/)
  .transform(Number).pipe(z.number().int().min(minimum).max(maximum));

export const orderListSchema = z.strictObject({
  offset: integerQuery(0).default(0), limit: integerQuery(1, 50).default(10),
});

export type OrderListQuery = z.infer<typeof orderListSchema>;

export const orderIdSchema = z.strictObject({ orderId: objectId });

export const orderStatusSchema = z.strictObject({ status: z.enum(["accepted", "completed", "cancelled"]) });

export type UpdateOrderStatusBody = z.infer<typeof orderStatusSchema>;

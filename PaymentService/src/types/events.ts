import { z } from "zod";

export const orderClosedSchema = z.object({
  type: z.enum(["order.cancelled", "order.payment_rejected"]),
  orderId: z.string().regex(/^[a-f\d]{24}$/i),
});

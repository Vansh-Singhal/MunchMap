import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);

export const orderChangeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("user.deleted"), userId: objectId }),
  z.object({ type: z.literal("outlet.removed"), vendorId: objectId }),
  z.object({ type: z.literal("payment.succeeded"), orderId: objectId, amountPaise: z.number().int() }),
]);

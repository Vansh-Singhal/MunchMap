import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);

export const accountEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("user.deleted"), userId: objectId }),
  z.object({ type: z.literal("outlet.removed"), vendorId: objectId }),
]);

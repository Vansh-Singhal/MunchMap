import { z } from "zod";

export const userDeletedSchema = z.object({
  type: z.literal("user.deleted"),
  userId: z.string().regex(/^[a-f\d]{24}$/i),
  role: z.enum(["student", "vendor", "admin"]),
});

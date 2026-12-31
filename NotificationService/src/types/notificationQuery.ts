import { z } from "zod";

const integerQuery = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) => z.string().regex(/^(0|[1-9]\d*)$/)
  .transform(Number).pipe(z.number().int().min(minimum).max(maximum));

export const notificationListSchema = z.strictObject({
  offset: integerQuery(0).default(0), limit: integerQuery(1, 50).default(10),
  unreadOnly: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
});

export type NotificationListQuery = z.infer<typeof notificationListSchema>;

export const notificationIdSchema = z.strictObject({
  notificationId: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid ID"),
});

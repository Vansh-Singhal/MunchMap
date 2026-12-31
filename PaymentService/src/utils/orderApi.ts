import { z } from "zod";
import { getOrderServiceUrl } from "./config";
import { getRequestId } from "./logger";

export class OrderApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

const orderResponse = z.object({
  order: z.object({
    _id: z.string().regex(/^[a-f0-9]{24}$/i),
    status: z.string(),
    totalPrice: z.number().nonnegative(),
    paymentDueAt: z.coerce.date().optional(),
  }),
});

export interface PayableOrder {
  _id: string;
  status: string;
  totalPaise: number;
  paymentDueAt?: Date | undefined;
}

export const fetchOwnOrder = async (orderId: string, token: string): Promise<PayableOrder> => {
  let response: Response;
  try {
    response = await fetch(`${getOrderServiceUrl()}/${encodeURIComponent(orderId)}`, {
      headers: { Cookie: `token=${encodeURIComponent(token)}`, "X-Request-Id": getRequestId() }, signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new OrderApiError(503, "Order service unavailable");
  }
  if (response.status === 404) throw new OrderApiError(404, "Order not found");
  if (response.status === 401 || response.status === 403) throw new OrderApiError(response.status, "Order access refused");
  if (!response.ok) throw new OrderApiError(503, "Order service unavailable");
  const result = orderResponse.safeParse(await response.json().catch(() => undefined));
  if (!result.success) throw new OrderApiError(503, "Invalid order service response");
  const { totalPrice, ...order } = result.data.order;
  return { ...order, totalPaise: Math.round(totalPrice * 100) };
};

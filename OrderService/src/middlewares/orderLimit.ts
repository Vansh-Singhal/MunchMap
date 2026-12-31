import { Response, NextFunction } from "express";
import { RateLimiterAbstract } from "rate-limiter-flexible";
import { OrderAuthRequest } from "../types/authRequest";
import { getOrderLimit } from "../utils/config";
import { handleError } from "../utils/handleError";
import { createLimiter, useLimit } from "../utils/rateLimiter";

let limiter: RateLimiterAbstract | undefined;

export const limitOrders = async (req: OrderAuthRequest, res: Response, next: NextFunction): Promise<void> => {
  limiter ??= createLimiter({ name: "orders", points: getOrderLimit(), seconds: 60 });
  const retryAfter = await useLimit(limiter, String(req.userId));
  if (!retryAfter) return next();
  res.set("Retry-After", String(retryAfter));
  handleError(res, `Too many orders. Try again in ${retryAfter} seconds.`, 429);
};

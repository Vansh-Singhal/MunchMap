import { RequestHandler } from "express";
import { IncomingMessage } from "http";
import { clientAddress } from "../utils/clientAddress";
import { getRequestLimit } from "../utils/config";
import { createLimiter, useLimit } from "../utils/rateLimiter";

export type RequestLimiter = (request: IncomingMessage) => Promise<number>;

export const createRequestLimiter = (): RequestLimiter => {
  const limiter = createLimiter({ name: "gateway", points: getRequestLimit(), seconds: 60 });
  return (request) => useLimit(limiter, clientAddress(request));
};

export const limitRequests = (limit: RequestLimiter): RequestHandler => async (req, res, next) => {
  const retryAfter = await limit(req);
  if (!retryAfter) return next();
  res.set("Retry-After", String(retryAfter)).status(429).json({
    errors: [{ message: "Too many requests. Try again shortly.", extensions: { code: "RATE_LIMITED", retryAfter } }],
  });
};

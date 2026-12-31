import { Response } from "express";
import mongoose from "mongoose";
import { ProviderError } from "../types/provider";
import { OrderApiError } from "./orderApi";
import { errorName, logger } from "./logger";

export const handleError = (res: Response, message = "Internal server error", status = 500): Response =>
  res.status(status).json({ success: false, message });

export const isDuplicateKey = (error: unknown): boolean =>
  error instanceof mongoose.mongo.MongoServerError && error.code === 11000;

export const handlePaymentError = (res: Response, error: unknown): Response => {
  if (error instanceof OrderApiError) return handleError(res, error.message, error.status);
  logger.error({ reason: errorName(error) }, "Payment operation failed");
  if (error instanceof ProviderError) return handleError(res, "Payment provider unavailable. Try again shortly.", 503);
  return handleError(res);
};

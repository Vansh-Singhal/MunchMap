import { Response } from "express";
import mongoose from "mongoose";
import { ServiceApiError } from "./serviceApi";
import { errorName, logger } from "./logger";

export const handleError = (res: Response, message = "Internal server error", status = 500): Response =>
  res.status(status).json({ success: false, message });

export const isDuplicateKey = (error: unknown): boolean =>
  error instanceof mongoose.mongo.MongoServerError && error.code === 11000;

export const handleOrderError = (res: Response, error: unknown): Response => {
  if (error instanceof ServiceApiError) return handleError(res, error.message, error.status);
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    return handleError(res, "Invalid order data", 400);
  }
  logger.error({ reason: errorName(error) }, "Order operation failed");
  return handleError(res);
};

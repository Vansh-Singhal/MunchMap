import { Response } from "express";
import mongoose from "mongoose";
import { errorName, logger } from "./logger";

export const handleError = (
  res: Response, message: string = "Unknown server error", statusCode: number = 500
): Response => res.status(statusCode).json({ success: false, message });

export const handleTooManyAttempts = (res: Response, retryAfter: number): Response => {
  const minutes = Math.ceil(retryAfter / 60);
  res.set("Retry-After", String(retryAfter));
  return handleError(res, `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, 429);
};

export const handleUserError = (res: Response, error: unknown): Response => {
  if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
    return handleError(res, "User email already exists", 409);
  }
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    return handleError(res, "Invalid user data", 400);
  }
  logger.error({ reason: errorName(error) }, "User operation failed");
  return handleError(res, "Internal server error", 500);
};

import { Response } from "express";
import mongoose from "mongoose";
import { errorName, logger } from "./logger";

export const handleError = (res: Response, message = "Internal server error", status = 500): Response =>
  res.status(status).json({ success: false, message });

export const isDuplicateKey = (error: unknown): boolean =>
  error instanceof mongoose.mongo.MongoServerError && error.code === 11000;

export const handleNotificationError = (res: Response, error: unknown): Response => {
  logger.error({ reason: errorName(error) }, "Notification operation failed");
  return handleError(res);
};

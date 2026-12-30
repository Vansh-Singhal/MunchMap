import { Response } from "express";
import mongoose from "mongoose";

export const handleError = (res: Response, message = "Internal server error", status = 500): Response =>
  res.status(status).json({ success: false, message });

export const isDuplicateKey = (error: unknown): boolean =>
  error instanceof mongoose.mongo.MongoServerError && error.code === 11000;

export const handleNotificationError = (res: Response, error: unknown): Response => {
  console.error("Notification operation failed", error instanceof Error ? error.name : "Unknown error");
  return handleError(res);
};

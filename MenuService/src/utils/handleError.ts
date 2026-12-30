import { Response } from "express";
import mongoose from "mongoose";
import { VendorApiError } from "./vendorApi";
import { errorName, logger } from "./logger";

export const handleError = (res: Response, message = "Internal server error", status = 500): Response =>
  res.status(status).json({ success: false, message });
export const handleMenuError = (res: Response, error: unknown): Response => {
  if (error instanceof VendorApiError) return handleError(res, error.message, error.status);
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    return handleError(res, "Invalid menu data", 400);
  }
  logger.error({ reason: errorName(error) }, "Menu operation failed");
  return handleError(res);
};

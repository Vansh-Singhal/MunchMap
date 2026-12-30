import { createHash, timingSafeEqual } from "node:crypto";
import { Request, Response, NextFunction } from "express";
import { handleError } from "../utils/handleError";

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

export const requireServiceKey = (req: Request, res: Response, next: NextFunction): void => {
  const expected = process.env.NOTIFICATION_SERVICE_KEY, given = req.get("X-Service-Key");
  if (!expected || !given || !timingSafeEqual(digest(given), digest(expected))) {
    handleError(res, "Service access required", 403);
    return;
  }
  next();
};

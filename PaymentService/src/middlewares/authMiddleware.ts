import { Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import { PaymentAuthRequest, UserRole } from "../types/authRequest";
import { handleError } from "../utils/handleError";
import { isLoginRevoked } from "../utils/loginRevocation";

export const protect = async (req: PaymentAuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const token: unknown = req.cookies?.token;
  if (typeof token !== "string" || !token) {
    handleError(res, "Authentication required", 401);
    return;
  }
  const secret = process.env.JWT_KEY;
  if (!secret) {
    handleError(res, "Authentication unavailable", 503);
    return;
  }
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (typeof decoded === "string" || typeof decoded.id !== "string" ||
        !Types.ObjectId.isValid(decoded.id) ||
        (decoded.role !== "student" && decoded.role !== "vendor" && decoded.role !== "admin")) {
      handleError(res, "Invalid authentication token", 401);
      return;
    }
    if (await isLoginRevoked(decoded)) {
      handleError(res, "Log in again", 401);
      return;
    }
    req.userId = decoded.id;
    req.role = decoded.role;
  } catch {
    handleError(res, "Invalid or expired authentication token", 401);
    return;
  }
  next();
};

export const requireRole = (role: UserRole) =>
  (req: PaymentAuthRequest, res: Response, next: NextFunction): void => {
    if (req.role !== role) {
      handleError(res, `${role[0]?.toUpperCase()}${role.slice(1)} access required`, 403);
      return;
    }
    next();
  };

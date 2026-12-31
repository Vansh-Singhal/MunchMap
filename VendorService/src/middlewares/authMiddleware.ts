import { Response, NextFunction } from "express";
import { Types } from "mongoose";
import { VendorAuthRequest } from "../types/authRequest";
import { isLoginRevoked } from "../utils/loginRevocation";
import { verifyToken } from "../utils/verifyToken";

const authenticate = async (
  req: VendorAuthRequest, res: Response, next: NextFunction, requiredRole?: "vendor" | "admin"
): Promise<void> => {
  const token: unknown = req.cookies?.token;
  if (token === undefined && !requiredRole) {
    next();
    return;
  }
  if (typeof token !== "string" || !token) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return;
  }
  const secret = process.env.JWT_KEY;
  if (!secret) {
    res.status(503).json({ success: false, message: "Authentication unavailable" });
    return;
  }
  try {
    const decoded = verifyToken(token, secret);
    if (typeof decoded === "string" || typeof decoded.id !== "string" ||
        !Types.ObjectId.isValid(decoded.id) ||
        (decoded.role !== "student" && decoded.role !== "vendor" && decoded.role !== "admin")) {
      res.status(401).json({ success: false, message: "Invalid authentication token" });
      return;
    }
    if (await isLoginRevoked(decoded)) {
      // Public pages stay readable for a browser that still holds an ended login.
      if (!requiredRole) return next();
      res.status(401).json({ success: false, message: "Log in again" });
      return;
    }
    if (requiredRole && decoded.role !== requiredRole) {
      const message = `${requiredRole === "vendor" ? "Vendor" : "Admin"} access required`;
      res.status(403).json({ success: false, message });
      return;
    }
    req.viewerRole = decoded.role;
    if (decoded.role === "vendor") req.vendorUserId = decoded.id;
  } catch {
    res.status(401).json({ success: false, message: "Invalid or expired authentication token" });
    return;
  }
  next();
};

export const requireVendor = (req: VendorAuthRequest, res: Response, next: NextFunction): Promise<void> =>
  authenticate(req, res, next, "vendor");

export const requireAdmin = (req: VendorAuthRequest, res: Response, next: NextFunction): Promise<void> =>
  authenticate(req, res, next, "admin");

// Anonymous browsing remains available; admin visibility requires a verified JWT.
export const identifyViewer = (req: VendorAuthRequest, res: Response, next: NextFunction): Promise<void> =>
  authenticate(req, res, next);

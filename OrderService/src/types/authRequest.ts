import { Request } from "express";

export type UserRole = "student" | "vendor" | "admin";

export interface OrderAuthRequest<P = Record<string, string>, B = unknown>
  extends Request<P, unknown, B> {
  userId?: string;
  role?: UserRole;
}

import { randomUUID } from "node:crypto";
import { Request, Response } from "express";
import bcrypt from "bcrypt";
import UserDB from "../models/User";
import { generateToken } from "../utils/generateToken";
import { tokenCookieOptions } from "../utils/config";
import { RegisterRequestBody } from "../types/RegisterReq";
import { LoginRequestBody } from "../types/LoginReq";
import { clearLoginAttempts, useLoginAttempt, useRegistration } from "../utils/attemptLimits";
import { handleError, handleTooManyAttempts, handleUserError } from "../utils/handleError";

const unknownAccountHash = bcrypt.hashSync(randomUUID(), 10);

export const registerUser = async (
  req: Request<Record<string, string>, unknown, RegisterRequestBody>, res: Response
): Promise<Response> => {
  try {
    const retryAfter = await useRegistration(req.ip ?? "unknown");
    if (retryAfter) return handleTooManyAttempts(res, retryAfter);
    const user = await UserDB.create({ ...req.body, password: await bcrypt.hash(req.body.password, 10) });
    return res.status(201).json({ success: true, message: "Account created successfully", user });
  } catch (error: unknown) {
    return handleUserError(res, error);
  }
};

export const loginUser = async (
  req: Request<Record<string, string>, unknown, LoginRequestBody>, res: Response
): Promise<Response> => {
  try {
    const { email, password, role } = req.body;
    const address = req.ip ?? "unknown";
    const retryAfter = await useLoginAttempt(email, address);
    if (retryAfter) return handleTooManyAttempts(res, retryAfter);
    const user = await UserDB.findOne({ email }).select("+password");
    const matches = await bcrypt.compare(password, user?.password ?? unknownAccountHash);
    if (!user || role !== user.role || !matches) {
      return handleError(res, "Email or password incorrect for role", 401);
    }
    await clearLoginAttempts(email, address);
    const token = generateToken(user);
    return res.status(200)
      .cookie("token", token, { ...tokenCookieOptions, maxAge: 24 * 60 * 60 * 1000 })
      .json({ success: true, message: `Welcome back, ${user.name}`, user });
  } catch (error: unknown) {
    return handleUserError(res, error);
  }
};

export const logoutUser = (_: Request, res: Response): Response => {
  res.clearCookie("token", tokenCookieOptions);
  return res.status(200).json({ success: true, message: "User logged out successfully" });
};

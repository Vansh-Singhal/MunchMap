import UserDB from "../models/User";
import { Response } from "express";
import bcrypt from "bcrypt";
import { AuthRequest } from "../types/authRequest";
import { UpdateUserBody, UpdatePasswordBody } from "../types/userBody";
import { accountEvent, dispatchAccountEvents } from "../utils/accountEvents";
import { setLoginCookie, tokenCookieOptions } from "../utils/config";
import { generateToken } from "../utils/generateToken";
import { revokeLogins } from "../utils/loginRevocation";
import { clearPasswordAttempts, usePasswordAttempt } from "../utils/attemptLimits";
import { handleError, handleTooManyAttempts, handleUserError } from "../utils/handleError";

export const getCurrentUser = async (req: AuthRequest, res: Response): Promise<Response> => {
  try {
    const user = await UserDB.findById(req.id);
    if (!user) return handleError(res, "User not found", 404);
    return res.status(200).json({ success: true, message: "User fetched successfully", user });
  } catch (error: unknown) {
    return handleUserError(res, error);
  }
};

export const updateCurrentUser = async (
  req: AuthRequest<Record<string, string>, UpdateUserBody>, res: Response
): Promise<Response> => {
  try {
    const user = await UserDB.findByIdAndUpdate(req.id, { $set: req.body }, { returnDocument: "after", runValidators: true });
    if (!user) return handleError(res, "User not found", 404);
    return res.status(200).json({ success: true, message: "Profile updated", user });
  } catch (error: unknown) {
    return handleUserError(res, error);
  }
};

export const updatePassword = async (
  req: AuthRequest<Record<string, string>, UpdatePasswordBody>, res: Response
): Promise<Response> => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await UserDB.findById(req.id).select("+password");
    if (!user) return handleError(res, "User not found", 404);
    const retryAfter = await usePasswordAttempt(user.id);
    if (retryAfter) return handleTooManyAttempts(res, retryAfter);
    if (!await bcrypt.compare(currentPassword, user.password)) {
      return handleError(res, "Current password is incorrect", 400);
    }
    await clearPasswordAttempts(user.id);
    const password = await bcrypt.hash(newPassword, 10), changedAt = new Date();
    const updated = await UserDB.findOneAndUpdate({ _id: user._id, password: user.password }, {
      $set: { password, loginsValidFrom: changedAt }, $push: { pendingEvents: accountEvent("password_changed") },
    });
    if (!updated) return handleError(res, "Password was changed elsewhere. Try again.", 409);
    await revokeLogins(user.id, changedAt);
    void dispatchAccountEvents();
    setLoginCookie(res, generateToken(updated));
    return res.status(200).json({ success: true, message: "Password updated successfully" });
  } catch (error: unknown) {
    return handleUserError(res, error);
  }
};

export const removeAccount = async (id: string | undefined): Promise<boolean> => {
  const deletedAt = new Date();
  const user = await UserDB.findByIdAndUpdate(id, {
    $set: { deletedAt, name: "Deleted account", contact: "-", password: "-", email: `${id}@deleted.invalid` },
    $push: { pendingEvents: accountEvent("deleted") },
  });
  if (!user) return false;
  await revokeLogins(user.id, deletedAt);
  void dispatchAccountEvents();
  return true;
};

export const deleteAccount = async (req: AuthRequest, res: Response): Promise<Response> => {
  try {
    if (!await removeAccount(req.id)) return handleError(res, "User not found", 404);
    res.clearCookie("token", tokenCookieOptions);
    return res.status(200).json({ success: true, message: "Account deleted successfully" });
  } catch (error: unknown) {
    return handleUserError(res, error);
  }
};

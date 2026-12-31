import { Request, Response } from "express";
import UserDB from "../models/User";
import { handleError, handleUserError } from "../utils/handleError";

export const getRecipient = async (req: Request<{ id: string }>, res: Response): Promise<Response> => {
  try {
    const user = await UserDB.findById(req.params.id).select("name email");
    if (!user) return handleError(res, "User not found", 404);
    return res.status(200).json({ success: true, message: "User found", user: { name: user.name, email: user.email } });
  } catch (error: unknown) {
    return handleUserError(res, error);
  }
};

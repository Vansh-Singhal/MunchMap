import { Response } from "express";
import NotificationDB from "../models/Notification";
import { NotificationAuthRequest } from "../types/authRequest";
import { NotificationListQuery } from "../types/notificationQuery";
import { handleError, handleNotificationError } from "../utils/handleError";

export const getMyNotifications = async (req: NotificationAuthRequest, res: Response): Promise<Response> => {
  if (!req.userId) return handleError(res, "Authentication required", 401);
  try {
    const { offset, limit, unreadOnly }: NotificationListQuery = res.locals.validatedQuery;
    const unread = { user: req.userId, readAt: null }, filter = unreadOnly ? unread : { user: req.userId };
    const [notifications, total, unreadCount] = await Promise.all([
      NotificationDB.find(filter).sort({ _id: -1 }).skip(offset).limit(limit),
      NotificationDB.countDocuments(filter), NotificationDB.countDocuments(unread),
    ]);
    return res.status(200).json({ success: true, message: "Notifications retrieved successfully",
      notifications, total, unreadCount, offset, limit, count: notifications.length });
  } catch (error: unknown) {
    return handleNotificationError(res, error);
  }
};

export const getNotificationById = async (
  req: NotificationAuthRequest<{ notificationId: string }>, res: Response
): Promise<Response> => {
  if (!req.userId) return handleError(res, "Authentication required", 401);
  try {
    const notification = await NotificationDB.findOne({ _id: req.params.notificationId, user: req.userId });
    if (!notification) return handleError(res, "Notification not found", 404);
    return res.status(200).json({ success: true, message: "Notification retrieved successfully", notification });
  } catch (error: unknown) {
    return handleNotificationError(res, error);
  }
};

export const markNotificationRead = async (
  req: NotificationAuthRequest<{ notificationId: string }>, res: Response
): Promise<Response> => {
  if (!req.userId) return handleError(res, "Authentication required", 401);
  try {
    const owned = { _id: req.params.notificationId, user: req.userId };
    await NotificationDB.updateOne({ ...owned, readAt: null }, { $set: { readAt: new Date() } });
    const notification = await NotificationDB.findOne(owned);
    if (!notification) return handleError(res, "Notification not found", 404);
    return res.status(200).json({ success: true, message: "Notification marked as read", notification });
  } catch (error: unknown) {
    return handleNotificationError(res, error);
  }
};

export const markAllNotificationsRead = async (req: NotificationAuthRequest, res: Response): Promise<Response> => {
  if (!req.userId) return handleError(res, "Authentication required", 401);
  try {
    await NotificationDB.updateMany({ user: req.userId, readAt: null }, { $set: { readAt: new Date() } });
    return res.status(200).json({ success: true, message: "All notifications marked as read" });
  } catch (error: unknown) {
    return handleNotificationError(res, error);
  }
};

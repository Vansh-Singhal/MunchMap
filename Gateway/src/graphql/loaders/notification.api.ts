import axios from "axios";
import { NotificationListInput, NotificationListResponse, NotificationResponse } from "../../types/notification.types";
import { BasicResponse } from "../../types/user.types";
import { GQLContext, RequestIdentity } from "../../utils/context";
import { buildCookieHeader } from "../utils/buildCookieHeader";
import { handleError } from "../utils/handleError";

const notificationServiceUrl = (): string => {
  const url = process.env.NOTIFICATION_SERVICE_URL;
  if (!url) throw new Error("NOTIFICATION_SERVICE_URL is required");
  return url.replace(/\/$/, "");
};
const requestOptions = (ctx: RequestIdentity) => ({
  headers: { Cookie: buildCookieHeader(ctx.cookies) }, withCredentials: true, timeout: 5000,
});

export default {
  myNotifications: async (input: NotificationListInput | undefined, ctx: GQLContext): Promise<NotificationListResponse> => {
    try {
      return (await axios.get<NotificationListResponse>(notificationServiceUrl(), {
        ...requestOptions(ctx),
        params: { offset: input?.offset ?? 0, limit: input?.limit ?? 10, unreadOnly: input?.unreadOnly ?? false },
      })).data;
    } catch (error: unknown) { return handleError(error); }
  },
  getNotification: async (notificationId: string, ctx: RequestIdentity): Promise<NotificationResponse> => {
    try {
      return (await axios.get<NotificationResponse>(
        `${notificationServiceUrl()}/${encodeURIComponent(notificationId)}`, requestOptions(ctx))).data;
    } catch (error: unknown) { return handleError(error); }
  },
  markRead: async (notificationId: string, ctx: GQLContext): Promise<NotificationResponse> => {
    try {
      return (await axios.patch<NotificationResponse>(
        `${notificationServiceUrl()}/${encodeURIComponent(notificationId)}/read`, undefined, requestOptions(ctx))).data;
    } catch (error: unknown) { return handleError(error); }
  },
  markAllRead: async (ctx: GQLContext): Promise<BasicResponse> => {
    try {
      return (await axios.patch<BasicResponse>(`${notificationServiceUrl()}/read`, undefined, requestOptions(ctx))).data;
    } catch (error: unknown) { return handleError(error); }
  },
};

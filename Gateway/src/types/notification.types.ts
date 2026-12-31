import { BasicResponse } from "./user.types";
import { ValidationIssue } from "./apiError.types";

export interface Notification {
  _id: string;
  type: string;
  title: string;
  body: string;
  orderId?: string;
  readAt?: string;
  createdAt: string;
}
export interface NotificationIdInput { notificationId: string }
export interface NotificationListInput { offset?: number; limit?: number; unreadOnly?: boolean }
export interface NotificationResponse extends BasicResponse {
  notification?: Notification;
  errors?: ValidationIssue[];
}
export interface NotificationListResponse extends BasicResponse {
  notifications?: Notification[];
  total?: number;
  unreadCount?: number;
  offset?: number;
  limit?: number;
  count?: number;
  errors?: ValidationIssue[];
}

import { randomUUID } from "node:crypto";
import NotificationDB from "../models/Notification";
import { isMailEnabled } from "../config/mailer";
import { eventSchema, OrderEvent } from "../types/events";
import { sendEmails } from "../utils/emailSender";
import { isDuplicateKey } from "../utils/handleError";
import { dispatchNotificationEvents } from "../utils/notificationEvents";
import { orderMessages } from "../utils/orderMessages";
import { fetchOutletOwner } from "../utils/recipients";

interface NewNotification {
  source: { eventId: string; type: string; occurredAt: Date };
  user: string;
  title: string;
  body: string;
  email: boolean;
  orderId?: string;
}

const notify = async ({ source, user, title, body, email, orderId }: NewNotification): Promise<void> => {
  try {
    await NotificationDB.updateOne({ sourceEventId: source.eventId, user }, {
      $setOnInsert: {
        occurredAt: source.occurredAt, type: source.type, title, body, ...(orderId ? { orderId } : {}),
        email: email && isMailEnabled()
          ? { status: "pending", attempts: 0, nextAttemptAt: new Date() } : { status: "none", attempts: 0 },
        pendingEvents: [{ eventId: randomUUID(), occurredAt: new Date() }],
      },
    }, { upsert: true });
  } catch (error: unknown) {
    if (!isDuplicateKey(error)) throw error;
  }
};

const notifyAboutOrder = async (event: OrderEvent): Promise<void> => {
  for (const { to, ...message } of orderMessages(event)) {
    const user = to === "student" ? event.userId : await fetchOutletOwner(event.vendorId);
    if (user) await notify({ source: event, user, orderId: event.orderId, ...message });
  }
};

export const handleEvent = async (value: unknown): Promise<void> => {
  const event = eventSchema.parse(value);
  if (event.type === "user.deleted") {
    await NotificationDB.deleteMany({ user: event.userId });
    return;
  }
  if (event.type === "user.password_changed") {
    await notify({
      source: event, user: event.userId, title: "Your password was changed", email: true,
      body: "Your password was changed and your other devices were logged out. If this was not you, contact support.",
    });
  } else if (event.type === "payment.refunded") {
    await notify({
      source: event, user: event.userId, orderId: event.orderId, title: "Refund sent", email: true,
      body: `₹${(event.amountPaise / 100).toFixed(2)} is on its way back to your payment method.`,
    });
  } else if (event.type === "outlet.approved" || event.type === "outlet.rejected") {
    const owner = await fetchOutletOwner(event.vendorId), approved = event.type === "outlet.approved";
    if (owner) await notify({
      source: event, user: owner, email: true,
      title: approved ? "Your outlet was approved" : "Your outlet was not approved",
      body: approved ? "Activate it to show it to students, then open it to take orders."
        : "Students cannot see it. Contact support to find out why.",
    });
  } else {
    await notifyAboutOrder(event);
  }
  void dispatchNotificationEvents();
  void sendEmails();
};

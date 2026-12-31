import { Schema, model, Types } from "mongoose";

export type EmailStatus = "none" | "pending" | "sent" | "skipped" | "failed";

export interface NotificationEvent {
  eventId: string;
  requestId?: string;
  occurredAt: Date;
}

export interface Notification {
  _id: Types.ObjectId;
  sourceEventId: string;
  occurredAt: Date;
  user: Types.ObjectId;
  type: string;
  title: string;
  body: string;
  orderId?: Types.ObjectId;
  readAt?: Date;
  email: { status: EmailStatus; attempts: number; nextAttemptAt?: Date };
  pendingEvents: NotificationEvent[];
  createdAt: Date;
  updatedAt: Date;
}

const keepSeconds = 90 * 24 * 60 * 60;

const NotificationEventSchema = new Schema<NotificationEvent>({
  eventId: { type: String, required: true },
  requestId: { type: String },
  occurredAt: { type: Date, required: true },
}, { _id: false });

const NotificationSchema = new Schema<Notification>({
  sourceEventId: { type: String, required: true, immutable: true, select: false },
  occurredAt: { type: Date, required: true, immutable: true, select: false },
  user: { type: Schema.Types.ObjectId, required: true, immutable: true, select: false },
  type: { type: String, required: true },
  title: { type: String, required: true },
  body: { type: String, required: true },
  orderId: { type: Schema.Types.ObjectId },
  readAt: { type: Date },
  email: {
    type: {
      status: { type: String, enum: ["none", "pending", "sent", "skipped", "failed"], required: true },
      attempts: { type: Number, default: 0 },
      nextAttemptAt: { type: Date },
    },
    _id: false, select: false,
  },
  pendingEvents: { type: [NotificationEventSchema], select: false },
}, {
  timestamps: true,
  toJSON: { transform: (_doc, { __v: _version, updatedAt: _updated, ...notification }) => notification },
});

NotificationSchema.index({ sourceEventId: 1, user: 1 }, { unique: true });
NotificationSchema.index({ user: 1, _id: -1 });
NotificationSchema.index({ user: 1, readAt: 1 });
NotificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: keepSeconds });
NotificationSchema.index({ "email.nextAttemptAt": 1 }, { partialFilterExpression: { "email.status": "pending" } });
NotificationSchema.index({ "pendingEvents.eventId": 1 }, { sparse: true });

const NotificationDB = model<Notification>("Notification", NotificationSchema);
export default NotificationDB;

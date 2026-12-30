import { Schema, model, Types } from "mongoose";

export const paymentStatuses = ["created", "succeeded", "review", "refunding", "refunded", "refund_failed"] as const;
export type PaymentStatus = typeof paymentStatuses[number];

export interface PaymentEvent {
  eventId: string;
  type: "succeeded" | "refunded";
  amountPaise: number;
  requestId?: string;
  occurredAt: Date;
}

export interface Refund {
  providerPaymentId: string;
  amountPaise: number;
  status: "pending" | "sent" | "failed";
  refundId?: string;
  attempts: number;
  nextAttemptAt?: Date;
  requestId?: string;
}

export interface Payment {
  _id: Types.ObjectId;
  order: Types.ObjectId;
  user: Types.ObjectId;
  amountPaise: number;
  provider: "sandbox" | "razorpay";
  providerOrderId?: string;
  status: PaymentStatus;
  orderClosed?: boolean;
  captures: { providerPaymentId: string; amountPaise: number }[];
  refunds: Refund[];
  checks: number;
  nextCheckAt?: Date;
  pendingEvents: PaymentEvent[];
  createdAt: Date;
  updatedAt: Date;
}

const paise = { type: Number, required: true, min: 0, validate: Number.isSafeInteger };

const CaptureSchema = new Schema({
  providerPaymentId: { type: String, required: true }, amountPaise: paise,
}, { _id: false });

const RefundSchema = new Schema<Refund>({
  providerPaymentId: { type: String, required: true },
  amountPaise: paise,
  status: { type: String, enum: ["pending", "sent", "failed"], required: true },
  refundId: { type: String },
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date },
  requestId: { type: String },
}, { _id: false });

const PaymentEventSchema = new Schema<PaymentEvent>({
  eventId: { type: String, required: true },
  type: { type: String, required: true },
  amountPaise: paise,
  requestId: { type: String },
  occurredAt: { type: Date, required: true },
}, { _id: false });

const PaymentSchema = new Schema<Payment>({
  order: { type: Schema.Types.ObjectId, required: true, unique: true, immutable: true },
  user: { type: Schema.Types.ObjectId, required: true, immutable: true },
  amountPaise: { ...paise, immutable: true },
  provider: { type: String, enum: ["sandbox", "razorpay"], required: true, immutable: true },
  providerOrderId: { type: String },
  status: { type: String, enum: paymentStatuses, default: "created", required: true },
  orderClosed: { type: Boolean },
  captures: { type: [CaptureSchema], default: [] },
  refunds: { type: [RefundSchema], default: [] },
  checks: { type: Number, default: 0 },
  nextCheckAt: { type: Date },
  pendingEvents: { type: [PaymentEventSchema], select: false },
}, {
  timestamps: true,
  toJSON: {
    transform: (_doc, { _id, order, amountPaise, status, refunds, createdAt, updatedAt }) => ({
      _id, order, amount: amountPaise / 100, currency: "INR", status, createdAt, updatedAt,
      refundedAmount: refunds.filter((refund) => refund.status === "sent")
        .reduce((sum, refund) => sum + refund.amountPaise, 0) / 100,
    }),
  },
});

PaymentSchema.index({ providerOrderId: 1 },
  { unique: true, partialFilterExpression: { providerOrderId: { $exists: true } } });
PaymentSchema.index({ status: 1, _id: -1 });
PaymentSchema.index({ "refunds.status": 1 }, { sparse: true });
PaymentSchema.index({ nextCheckAt: 1 }, { sparse: true });
PaymentSchema.index({ "refunds.nextAttemptAt": 1 }, { sparse: true });
PaymentSchema.index({ "pendingEvents.eventId": 1 }, { sparse: true });

const PaymentDB = model<Payment>("Payment", PaymentSchema);
export default PaymentDB;

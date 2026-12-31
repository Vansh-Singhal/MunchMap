import { Schema, model, Types } from "mongoose";
import { getPaymentMinutes } from "../utils/config";

export const orderStatuses = ["pending", "confirmed", "accepted", "completed", "cancelled"] as const;
export type OrderStatus = typeof orderStatuses[number];

export type Canceller = "student" | "vendor" | "system";

export interface PendingOrderEvent {
  eventId: string;
  type: "created" | "payment_rejected" | Exclude<OrderStatus, "pending">;
  status: OrderStatus;
  cancelledBy?: Canceller;
  requestId?: string;
  occurredAt: Date;
}

export interface OrderItem {
  menuItemId: Types.ObjectId;
  name: string;
  pricePaise: number;
  quantity: number;
}

export interface Order {
  _id: Types.ObjectId;
  idempotencyKey?: string;
  orderNumber: number;
  dailyNumber: number;
  orderDate: string;
  user: Types.ObjectId;
  vendor: Types.ObjectId;
  outletName?: string;
  items: OrderItem[];
  totalPaise: number;
  status: OrderStatus;
  confirmedAt?: Date;
  pendingEvents: PendingOrderEvent[];
  createdAt: Date;
  updatedAt: Date;
}

const paymentDueAt = (createdAt: Date): Date =>
  new Date(createdAt.getTime() + getPaymentMinutes() * 60 * 1000);

const paise = { type: Number, required: true, min: 0, validate: Number.isSafeInteger };

const OrderItemSchema = new Schema<OrderItem>({
  menuItemId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true },
  pricePaise: paise,
  quantity: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
}, {
  _id: false,
  toJSON: {
    transform: (_doc, result) => {
      const { pricePaise, ...item } = result;
      return { ...item, price: pricePaise / 100 };
    },
  },
});

const PendingOrderEventSchema = new Schema<PendingOrderEvent>({
  eventId: { type: String, required: true },
  type: { type: String, required: true },
  status: { type: String, enum: orderStatuses, required: true },
  cancelledBy: { type: String },
  requestId: { type: String },
  occurredAt: { type: Date, required: true },
}, { _id: false });

const OrderSchema = new Schema<Order>({
  idempotencyKey: { type: String, immutable: true },
  orderNumber: { type: Number, required: true, unique: true, immutable: true },
  dailyNumber: { type: Number, required: true, immutable: true },
  orderDate: { type: String, required: true, immutable: true },
  user: { type: Schema.Types.ObjectId, required: true, immutable: true },
  vendor: { type: Schema.Types.ObjectId, required: true, immutable: true },
  outletName: { type: String, immutable: true },
  items: { type: [OrderItemSchema], required: true },
  totalPaise: paise,
  status: { type: String, enum: orderStatuses, default: "pending", required: true },
  confirmedAt: { type: Date },
  pendingEvents: { type: [PendingOrderEventSchema], select: false },
}, {
  timestamps: true,
  toJSON: {
    transform: (_doc, result) => {
      const { totalPaise, pendingEvents: _events, idempotencyKey: _key, __v: _version, ...order } = result;
      return {
        ...order, totalPrice: totalPaise / 100, currency: "INR",
        ...(order.status === "pending" ? { paymentDueAt: paymentDueAt(order.createdAt) } : {}),
      };
    },
  },
});

OrderSchema.index({ vendor: 1, orderDate: 1, dailyNumber: 1 }, { unique: true });
OrderSchema.index({ user: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $exists: true } } });
OrderSchema.index({ user: 1, _id: -1 });
OrderSchema.index({ vendor: 1, _id: -1 });
OrderSchema.index({ status: 1, createdAt: 1 });
OrderSchema.index({ "pendingEvents.eventId": 1 }, { sparse: true });

const OrderDB = model<Order>("Order", OrderSchema);
export default OrderDB;

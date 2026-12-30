import { BasicResponse } from "./user.types";

export type OrderStatus = "pending" | "confirmed" | "accepted" | "completed" | "cancelled";

export interface OrderItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
}

export interface Order {
  _id: string;
  orderNumber: number;
  dailyNumber: number;
  orderDate: string;
  user: string;
  vendor: string;
  outletName?: string;
  items: OrderItem[];
  totalPrice: number;
  currency: "INR";
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOrderInput {
  idempotencyKey: string;
  vendorId: string;
  items: { menuItemId: string; quantity: number }[];
}
export interface OrderIdInput { orderId: string }
export interface OrderPaginationInput { offset?: number; limit?: number }
export interface UpdateOrderStatusInput extends OrderIdInput {
  status: "accepted" | "completed" | "cancelled";
}
export interface OrderResponse extends BasicResponse { order?: Order }
export interface OrderListResponse extends BasicResponse {
  orders?: Order[];
  total?: number;
  offset?: number;
  limit?: number;
  count?: number;
}

export interface OrderEvent {
  eventId: string;
  type: string;
  orderId: string;
  vendorId: string;
}

import { BasicResponse } from "./user.types";
import { ValidationIssue } from "./apiError.types";

export type PaymentStatus = "created" | "succeeded" | "review" | "refunding" | "refunded" | "refund_failed";

export interface Payment {
  _id: string;
  order: string;
  amount: number;
  refundedAmount: number;
  currency: "INR";
  status: PaymentStatus;
  createdAt: string;
  updatedAt: string;
}
export interface Checkout {
  paymentId: string;
  provider: string;
  publicKey: string;
  providerOrderId: string;
  amountPaise: number;
  amount: number;
  currency: "INR";
}
export interface PaymentListInput { offset?: number; limit?: number; status?: PaymentStatus }
export interface CheckoutResponse extends BasicResponse {
  checkout?: Checkout;
  errors?: ValidationIssue[];
}
export interface PaymentResponse extends BasicResponse {
  payment?: Payment;
  errors?: ValidationIssue[];
}
export interface PaymentListResponse extends BasicResponse {
  payments?: Payment[];
  total?: number;
  offset?: number;
  limit?: number;
  count?: number;
  errors?: ValidationIssue[];
}

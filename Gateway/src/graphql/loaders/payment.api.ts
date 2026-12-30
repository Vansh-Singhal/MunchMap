import axios from "axios";
import { CheckoutResponse, PaymentListInput, PaymentListResponse, PaymentResponse } from "../../types/payment.types";
import { BasicResponse } from "../../types/user.types";
import { GQLContext } from "../../utils/context";
import { buildCookieHeader } from "../utils/buildCookieHeader";
import { handleError } from "../utils/handleError";

const paymentServiceUrl = (): string => {
  const url = process.env.PAYMENT_SERVICE_URL;
  if (!url) throw new Error("PAYMENT_SERVICE_URL is required");
  return url.replace(/\/$/, "");
};
// Starting a payment waits for OrderService and the payment provider.
const requestOptions = (ctx: GQLContext, timeout = 5000) => ({
  headers: { Cookie: buildCookieHeader(ctx.cookies) }, withCredentials: true, timeout,
});

export default {
  startPayment: async (orderId: string, ctx: GQLContext): Promise<CheckoutResponse> => {
    try {
      return (await axios.post<CheckoutResponse>(paymentServiceUrl(), { orderId }, requestOptions(ctx, 17000))).data;
    } catch (error: unknown) { return handleError(error); }
  },
  payInSandbox: async (orderId: string, ctx: GQLContext): Promise<BasicResponse> => {
    try {
      return (await axios.post<BasicResponse>(`${paymentServiceUrl()}/sandbox`, { orderId }, requestOptions(ctx))).data;
    } catch (error: unknown) { return handleError(error); }
  },
  getPaymentForOrder: async (orderId: string, ctx: GQLContext): Promise<PaymentResponse> => {
    try {
      return (await axios.get<PaymentResponse>(
        `${paymentServiceUrl()}/order/${encodeURIComponent(orderId)}`, requestOptions(ctx))).data;
    } catch (error: unknown) { return handleError(error); }
  },
  getAllPayments: async (input: PaymentListInput | undefined, ctx: GQLContext): Promise<PaymentListResponse> => {
    try {
      return (await axios.get<PaymentListResponse>(paymentServiceUrl(), {
        ...requestOptions(ctx),
        params: { offset: input?.offset ?? 0, limit: input?.limit ?? 10, ...(input?.status ? { status: input.status } : {}) },
      })).data;
    } catch (error: unknown) { return handleError(error); }
  },
};

import axios from "axios";
import { GQLContext, RequestIdentity } from "../../utils/context";
import { CreateOrderInput, OrderListResponse, OrderPaginationInput, OrderResponse,
  UpdateOrderStatusInput } from "../../types/order.types";
import { buildCookieHeader } from "../utils/buildCookieHeader";
import { handleError } from "../utils/handleError";

const orderServiceUrl = (): string => {
  const url = process.env.ORDER_SERVICE_URL;
  if (!url) throw new Error("ORDER_SERVICE_URL is required");
  return url.replace(/\/$/, "");
};
const requestOptions = (ctx: RequestIdentity) => ({
  headers: { Cookie: buildCookieHeader(ctx.cookies) }, withCredentials: true, timeout: 5000,
});
const getList = async (path: string, input: OrderPaginationInput | undefined, ctx: GQLContext): Promise<OrderListResponse> => {
  try {
    return (await axios.get<OrderListResponse>(`${orderServiceUrl()}${path}`, {
      ...requestOptions(ctx), params: { offset: input?.offset ?? 0, limit: input?.limit ?? 10 },
    })).data;
  } catch (error: unknown) { return handleError(error); }
};
const patchOrder = async (path: string, body: unknown, ctx: GQLContext): Promise<OrderResponse> => {
  try { return (await axios.patch<OrderResponse>(`${orderServiceUrl()}${path}`, body, requestOptions(ctx))).data; }
  catch (error: unknown) { return handleError(error); }
};

export default {
  createOrder: async (input: CreateOrderInput, ctx: GQLContext): Promise<OrderResponse> => {
    try {
      return (await axios.post<OrderResponse>(orderServiceUrl(), input, { ...requestOptions(ctx), timeout: 15000 })).data;
    } catch (error: unknown) { return handleError(error); }
  },
  getOrderById: async (orderId: string, ctx: RequestIdentity): Promise<OrderResponse> => {
    try {
      return (await axios.get<OrderResponse>(`${orderServiceUrl()}/${encodeURIComponent(orderId)}`, requestOptions(ctx))).data;
    } catch (error: unknown) { return handleError(error); }
  },
  myOrders: (input: OrderPaginationInput | undefined, ctx: GQLContext): Promise<OrderListResponse> =>
    getList("/me", input, ctx),
  outletOrders: (input: OrderPaginationInput | undefined, ctx: GQLContext): Promise<OrderListResponse> =>
    getList("/outlet", input, ctx),
  getAllOrders: (input: OrderPaginationInput | undefined, ctx: GQLContext): Promise<OrderListResponse> =>
    getList("", input, ctx),
  updateOrderStatus: (input: UpdateOrderStatusInput, ctx: GQLContext): Promise<OrderResponse> =>
    patchOrder(`/${encodeURIComponent(input.orderId)}/status`, { status: input.status }, ctx),
  cancelMyOrder: (orderId: string, ctx: GQLContext): Promise<OrderResponse> =>
    patchOrder(`/${encodeURIComponent(orderId)}/cancel`, undefined, ctx),
};

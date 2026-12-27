import { GQLContext } from "../../utils/context";
import { InputWrapper } from "../../types/user.types";
import { CreateOrderInput, OrderIdInput, OrderPaginationInput, UpdateOrderStatusInput } from "../../types/order.types";
import orderAPI from "../loaders/order.api";

export const orderResolvers = {
  Query: {
    getOrderById: (_: unknown, { input }: InputWrapper<OrderIdInput>, ctx: GQLContext) =>
      orderAPI.getOrderById(input.orderId, ctx),
    myOrders: (_: unknown, { input }: { input?: OrderPaginationInput }, ctx: GQLContext) =>
      orderAPI.myOrders(input, ctx),
    outletOrders: (_: unknown, { input }: { input?: OrderPaginationInput }, ctx: GQLContext) =>
      orderAPI.outletOrders(input, ctx),
    getAllOrders: (_: unknown, { input }: { input?: OrderPaginationInput }, ctx: GQLContext) =>
      orderAPI.getAllOrders(input, ctx),
  },
  Mutation: {
    createOrder: (_: unknown, { input }: InputWrapper<CreateOrderInput>, ctx: GQLContext) =>
      orderAPI.createOrder(input, ctx),
    updateOrderStatus: (_: unknown, { input }: InputWrapper<UpdateOrderStatusInput>, ctx: GQLContext) =>
      orderAPI.updateOrderStatus(input, ctx),
    cancelMyOrder: (_: unknown, { input }: InputWrapper<OrderIdInput>, ctx: GQLContext) =>
      orderAPI.cancelMyOrder(input.orderId, ctx),
  },
};

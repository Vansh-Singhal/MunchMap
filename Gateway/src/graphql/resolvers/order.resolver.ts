import { GraphQLError } from "graphql";
import { GQLContext, RequestIdentity } from "../../utils/context";
import { InputWrapper } from "../../types/user.types";
import { CreateOrderInput, Order, OrderIdInput, OrderPaginationInput, UpdateOrderStatusInput } from "../../types/order.types";
import { OrderEvent } from "../../types/event.types";
import orderAPI from "../loaders/order.api";
import vendorAPI from "../loaders/vendor.api";
import { resetNestedMenus } from "../utils/nestedMenus";
import { loadOutlet } from "../utils/outletLoader";
import { livePubSub, orderTopic, outletOrdersTopic } from "../utils/livePubSub";

const currentOrder = (event: OrderEvent, _: unknown, ctx: RequestIdentity) => {
  resetNestedMenus(ctx);
  return orderAPI.getOrderById(event.orderId, ctx);
};

export const orderResolvers = {
  Order: {
    outlet: ({ vendor }: Order, _: unknown, ctx: RequestIdentity) => loadOutlet(vendor, ctx),
  },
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
  Subscription: {
    orderUpdated: {
      subscribe: async (_: unknown, { input }: InputWrapper<OrderIdInput>, ctx: RequestIdentity) => {
        const { order, message } = await orderAPI.getOrderById(input.orderId, ctx);
        if (!order) throw new GraphQLError(message);
        return livePubSub.asyncIterableIterator<OrderEvent>(orderTopic(order._id));
      },
      resolve: currentOrder,
    },
    outletOrderUpdated: {
      subscribe: async (_: unknown, __: unknown, ctx: RequestIdentity) => {
        const { vendor, message } = await vendorAPI.getMe(ctx);
        if (!vendor) throw new GraphQLError(message);
        return livePubSub.asyncIterableIterator<OrderEvent>(outletOrdersTopic(vendor._id));
      },
      resolve: currentOrder,
    },
  },
};

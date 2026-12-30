import { OrderIdInput } from "../../types/order.types";
import { PaymentListInput } from "../../types/payment.types";
import { InputWrapper } from "../../types/user.types";
import { GQLContext } from "../../utils/context";
import paymentAPI from "../loaders/payment.api";

export const paymentResolvers = {
  Query: {
    paymentForOrder: (_: unknown, { input }: InputWrapper<OrderIdInput>, ctx: GQLContext) =>
      paymentAPI.getPaymentForOrder(input.orderId, ctx),
    getAllPayments: (_: unknown, { input }: { input?: PaymentListInput }, ctx: GQLContext) =>
      paymentAPI.getAllPayments(input, ctx),
  },
  Mutation: {
    startPayment: (_: unknown, { input }: InputWrapper<OrderIdInput>, ctx: GQLContext) =>
      paymentAPI.startPayment(input.orderId, ctx),
    payInSandbox: (_: unknown, { input }: InputWrapper<OrderIdInput>, ctx: GQLContext) =>
      paymentAPI.payInSandbox(input.orderId, ctx),
  },
};

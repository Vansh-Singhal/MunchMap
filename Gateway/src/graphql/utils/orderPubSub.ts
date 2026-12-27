import { PubSub } from "graphql-subscriptions";
import { OrderEvent } from "../../types/order.types";

export const orderPubSub = new PubSub();
export const orderTopic = (orderId: string): string => `order:${orderId}`;
export const outletTopic = (vendorId: string): string => `outlet:${vendorId}`;

export const broadcastOrderEvent = async (event: OrderEvent): Promise<void> => {
  await Promise.all([
    orderPubSub.publish(orderTopic(event.orderId), event),
    orderPubSub.publish(outletTopic(event.vendorId), event),
  ]);
};

import { PubSub } from "graphql-subscriptions";
import { LiveEvent, MenuEvent, NotificationEvent, OrderEvent, OutletEvent } from "../../types/event.types";
import { closeConnections } from "./liveConnections";

export const livePubSub = new PubSub();
export const orderTopic = (orderId: string): string => `order:${orderId}`;
export const outletOrdersTopic = (vendorId: string): string => `outlet-orders:${vendorId}`;
export const outletTopic = (vendorId: string): string => `outlet:${vendorId}`;
export const menuTopic = (vendorId: string): string => `menu:${vendorId}`;
export const userTopic = (userId: string): string => `user:${userId}`;

const isOrder = (event: LiveEvent): event is OrderEvent => event.type.startsWith("order.");
const isOutlet = (event: LiveEvent): event is OutletEvent => event.type.startsWith("outlet.");
const isMenu = (event: LiveEvent): event is MenuEvent => event.type.startsWith("menu.");
const isNotification = (event: LiveEvent): event is NotificationEvent => event.type.startsWith("notification.");

const topicsOf = (event: LiveEvent): string[] => {
  if (isOrder(event)) {
    return [orderTopic(event.orderId), ...(event.confirmed ? [outletOrdersTopic(event.vendorId)] : [])];
  }
  if (isOutlet(event)) return [outletTopic(event.vendorId)];
  if (isMenu(event)) return [menuTopic(event.vendorId)];
  if (isNotification(event)) return [userTopic(event.userId)];
  closeConnections(event.userId);
  return [];
};

export const broadcastEvent = async (event: LiveEvent): Promise<void> => {
  await Promise.all(topicsOf(event).map((topic) => livePubSub.publish(topic, event)));
};

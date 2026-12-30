export interface OrderEvent {
  eventId: string; type: `order.${string}`; orderId: string; vendorId: string; confirmed?: boolean;
}
export interface OutletEvent { eventId: string; type: `outlet.${string}`; vendorId: string }
export interface MenuEvent { eventId: string; type: `menu.${string}`; vendorId: string; menuItemId: string }
export interface AccountEvent { eventId: string; type: `user.${string}`; userId: string }
export interface NotificationEvent {
  eventId: string; type: `notification.${string}`; userId: string; notificationId: string;
}
export type LiveEvent = OrderEvent | OutletEvent | MenuEvent | AccountEvent | NotificationEvent;

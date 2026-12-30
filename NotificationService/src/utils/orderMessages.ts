import { OrderEvent } from "../types/events";

export interface Message {
  to: "student" | "vendor";
  title: string;
  body: string;
  email: boolean;
}

export const orderMessages = (event: OrderEvent): Message[] => {
  const order = `Order #${event.dailyNumber}`, { outletName } = event;
  switch (event.type) {
    case "order.confirmed":
      return [
        { to: "vendor", title: "New order", body: `${order} was placed and paid for.`, email: false },
        { to: "student", title: "Order confirmed", body: `${order} from ${outletName} is confirmed.`, email: true },
      ];
    case "order.accepted":
      return [{ to: "student", title: "Order accepted", body: `${order} was accepted by ${outletName}.`, email: true }];
    case "order.completed":
      return [{ to: "student", title: "Order completed", body: `${order} from ${outletName} is complete.`, email: false }];
    case "order.cancelled": {
      const { cancelledBy, confirmed } = event;
      const cancelled = `${order} from ${outletName} was cancelled`;
      const ending = confirmed ? ". Any payment will be returned in full."
        : cancelledBy === "system" ? " because it was not paid in time." : ".";
      const student: Message = {
        to: "student", title: "Order cancelled", email: confirmed,
        body: cancelled + ending,
      };
      const vendor: Message = { to: "vendor", title: "Order cancelled", body: `${order} was cancelled.`, email: false };
      return [...(cancelledBy === "student" ? [] : [student]), ...(cancelledBy === "vendor" || !confirmed ? [] : [vendor])];
    }
  }
};

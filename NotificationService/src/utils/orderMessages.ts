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
    case "order.created":
      return [{ to: "vendor", title: "New order", body: `${order} was placed.`, email: false }];
    case "order.accepted":
      return [{ to: "student", title: "Order accepted", body: `${order} was accepted by ${outletName}.`, email: true }];
    case "order.completed":
      return [{ to: "student", title: "Order completed", body: `${order} from ${outletName} is complete.`, email: false }];
    case "order.cancelled": {
      const vendor: Message = { to: "vendor", title: "Order cancelled", body: `${order} was cancelled.`, email: false };
      const student: Message = {
        to: "student", title: "Order cancelled", body: `${order} from ${outletName} was cancelled.`, email: true,
      };
      if (event.cancelledBy === "system") return [student, vendor];
      return [event.cancelledBy === "student" ? vendor : student];
    }
  }
};

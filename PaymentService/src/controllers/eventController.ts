import { orderClosedSchema } from "../types/events";
import { refundOrder } from "../utils/captures";

export const handleOrderClosed = async (event: unknown): Promise<void> =>
  refundOrder(orderClosedSchema.parse(event).orderId);

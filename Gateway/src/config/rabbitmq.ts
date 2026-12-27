import { ChannelModel, connect } from "amqplib";
import { OrderEvent } from "../types/order.types";

const orderExchange = "munchmap.orders";

const isOrderEvent = (value: unknown): value is OrderEvent =>
  typeof value === "object" && value !== null &&
  "eventId" in value && typeof value.eventId === "string" &&
  "type" in value && typeof value.type === "string" &&
  "orderId" in value && typeof value.orderId === "string" &&
  "vendorId" in value && typeof value.vendorId === "string";

const parseOrderEvent = (content: Buffer): OrderEvent | undefined => {
  try {
    const value: unknown = JSON.parse(content.toString());
    return isOrderEvent(value) ? value : undefined;
  } catch {
    return undefined;
  }
};

const reconnect = async (model: ChannelModel): Promise<void> => {
  try { await model.close(); } catch { console.error("RabbitMQ connection already closed"); }
};

const consume = async (model: ChannelModel, onEvent: (event: OrderEvent) => Promise<void>): Promise<void> => {
  const channel = await model.createChannel();
  channel.on("error", () => void reconnect(model));
  await channel.assertExchange(orderExchange, "topic", { durable: true });
  const { queue } = await channel.assertQueue("", { exclusive: true, autoDelete: true });
  await channel.bindQueue(queue, orderExchange, "order.*");
  await channel.consume(queue, (message) => {
    if (!message) return void reconnect(model);
    const event = parseOrderEvent(message.content);
    if (!event) return console.error("Ignored malformed order event");
    onEvent(event).catch(() => console.error("Order event broadcast failed"));
  }, { noAck: true });
};

export const consumeOrderEvents = async (onEvent: (event: OrderEvent) => Promise<void>): Promise<void> => {
  const url = process.env.RABBITMQ_URL;
  if (!url) {
    console.log("RABBITMQ_URL is not set; live order updates are disabled");
    return;
  }
  const connection = await connect(url, {
    recovery: { waitForConnect: false, maxDelay: 10000, setup: (model: ChannelModel) => consume(model, onEvent) },
  });
  connection.on("connect", () => console.log("RabbitMQ connected successfully"));
  connection.on("connect-failed", () => console.error("RabbitMQ unavailable, retrying"));
  connection.on("error", () => console.error("RabbitMQ connection failed"));
};

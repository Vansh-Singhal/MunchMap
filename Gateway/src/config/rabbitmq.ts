import { ChannelModel, connect } from "amqplib";
import { LiveEvent } from "../types/event.types";

const sources: Record<string, { exchange: string; ids: string[] }> = {
  order: { exchange: "munchmap.orders", ids: ["orderId", "vendorId"] },
  outlet: { exchange: "munchmap.outlets", ids: ["vendorId"] },
  menu: { exchange: "munchmap.menus", ids: ["vendorId", "menuItemId"] },
  user: { exchange: "munchmap.users", ids: ["userId"] },
  notification: { exchange: "munchmap.notifications", ids: ["userId", "notificationId"] },
};

const isLiveEvent = (value: unknown): value is LiveEvent => {
  if (typeof value !== "object" || value === null || !("type" in value) || typeof value.type !== "string") return false;
  const fields = new Map<string, unknown>(Object.entries(value));
  const ids = sources[value.type.split(".")[0] ?? ""]?.ids;
  return ids !== undefined && ["eventId", ...ids].every((name) => typeof fields.get(name) === "string");
};

export const parseEvent = (content: Buffer): LiveEvent | undefined => {
  try {
    const value: unknown = JSON.parse(content.toString());
    return isLiveEvent(value) ? value : undefined;
  } catch {
    return undefined;
  }
};

const reconnect = async (model: ChannelModel): Promise<void> => {
  try { await model.close(); } catch { console.error("RabbitMQ connection already closed"); }
};

const consume = async (model: ChannelModel, onEvent: (event: LiveEvent) => Promise<void>): Promise<void> => {
  const channel = await model.createChannel();
  channel.on("error", () => void reconnect(model));
  const { queue } = await channel.assertQueue("", { exclusive: true, autoDelete: true });
  for (const [domain, { exchange }] of Object.entries(sources)) {
    await channel.assertExchange(exchange, "topic", { durable: true });
    await channel.bindQueue(queue, exchange, `${domain}.*`);
  }
  await channel.consume(queue, (message) => {
    if (!message) return void reconnect(model);
    const event = parseEvent(message.content);
    if (!event) return console.error("Ignored malformed event");
    onEvent(event).catch(() => console.error("Event broadcast failed"));
  }, { noAck: true });
};

export const consumeLiveEvents = async (onEvent: (event: LiveEvent) => Promise<void>): Promise<void> => {
  const url = process.env.RABBITMQ_URL;
  if (!url) {
    console.log("RABBITMQ_URL is not set; live updates are disabled");
    return;
  }
  const connection = await connect(url, {
    recovery: { waitForConnect: false, maxDelay: 10000, setup: (model: ChannelModel) => consume(model, onEvent) },
  });
  connection.on("connect", () => console.log("RabbitMQ connected successfully"));
  connection.on("connect-failed", () => console.error("RabbitMQ unavailable, retrying"));
  connection.on("error", () => console.error("RabbitMQ connection failed"));
};

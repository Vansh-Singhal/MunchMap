import { ChannelModel, connect, RecoveringChannelModel } from "amqplib";
import { LiveEvent } from "../types/event.types";
import { logger, withRequestId } from "../utils/logger";

const sources: Record<string, { exchange: string; ids: string[] }> = {
  order: { exchange: "munchmap.orders", ids: ["orderId", "vendorId"] },
  outlet: { exchange: "munchmap.outlets", ids: ["vendorId"] },
  menu: { exchange: "munchmap.menus", ids: ["vendorId", "menuItemId"] },
  user: { exchange: "munchmap.users", ids: ["userId"] },
  notification: { exchange: "munchmap.notifications", ids: ["userId", "notificationId"] },
};

let connection: RecoveringChannelModel | undefined;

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
  try { await model.close(); } catch { logger.error("RabbitMQ connection already closed"); }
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
    if (!event) return logger.error("Ignored malformed event");
    withRequestId(message.properties.correlationId, () => onEvent(event)).catch(() => logger.error("Event broadcast failed"));
  }, { noAck: true });
};

export const stopLiveEvents = async (): Promise<void> => connection?.close();

export const consumeLiveEvents = async (onEvent: (event: LiveEvent) => Promise<void>): Promise<void> => {
  const url = process.env.RABBITMQ_URL;
  if (!url) {
    logger.info("RABBITMQ_URL is not set; live updates are disabled");
    return;
  }
  connection = await connect(url, {
    recovery: { waitForConnect: false, maxDelay: 10000, setup: (model: ChannelModel) => consume(model, onEvent) },
  });
  connection.on("connect", () => logger.info("RabbitMQ connected successfully"));
  connection.on("connect-failed", () => logger.error("RabbitMQ unavailable, retrying"));
  connection.on("error", () => logger.error("RabbitMQ connection failed"));
};

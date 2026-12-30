import { ChannelModel, connect, ConfirmChannel, ConsumeMessage, RecoveringChannelModel } from "amqplib";
import { ZodError } from "zod";
import { getRabbitMqUrl } from "../utils/config";
import { errorName, eventDetails, getRequestId, logger, withRequestId } from "../utils/logger";

interface EventQueue {
  queue: string;
  sources: Record<string, string[]>;
  handle: (event: unknown) => Promise<void>;
}

const retryDelayMs = 10 * 1000;
const maxAttempts = 360;

let connection: RecoveringChannelModel | undefined;
let cancel: (() => Promise<unknown>) | undefined;
let current: Promise<void> = Promise.resolve();

const quorum = (deadLetterQueue?: string, extra: Record<string, unknown> = {}) => ({
  durable: true,
  arguments: {
    "x-queue-type": "quorum",
    ...(deadLetterQueue ? {
      "x-dead-letter-exchange": "", "x-dead-letter-routing-key": deadLetterQueue,
      "x-dead-letter-strategy": "at-least-once", "x-overflow": "reject-publish",
    } : {}),
    ...extra,
  },
});

const attemptsOf = (message: ConsumeMessage, queue: string): number =>
  message.properties.headers?.["x-death"]?.find((death) => death.queue === queue)?.count ?? 0;

const setAside = (channel: ConfirmChannel, queue: string, message: ConsumeMessage): Promise<void> =>
  new Promise((resolve, reject) => {
    channel.sendToQueue(`${queue}.failed`, message.content,
      { persistent: true, contentType: "application/json", messageId: message.properties.messageId, correlationId: getRequestId() },
      (error: unknown) => error ? reject(error) : resolve());
  });

const reconnect = async (model: ChannelModel): Promise<void> => {
  try { await model.close(); } catch { logger.error("RabbitMQ connection already closed"); }
};

const process = async (
  channel: ConfirmChannel, { queue, handle }: EventQueue, message: ConsumeMessage
): Promise<void> => {
  try {
    const event: unknown = JSON.parse(message.content.toString());
    await handle(event);
    logger.info(eventDetails(event), "Event handled");
  } catch (error: unknown) {
    const malformed = error instanceof ZodError || error instanceof SyntaxError;
    logger.error({ messageId: message.properties.messageId, reason: errorName(error) }, "Event could not be handled");
    if (!malformed && attemptsOf(message, queue) < maxAttempts) return channel.nack(message, false, false);
    await setAside(channel, queue, message);
  }
  channel.ack(message);
};

const consume = async (model: ChannelModel, events: EventQueue): Promise<void> => {
  const { queue, sources } = events;
  const channel = await model.createConfirmChannel();
  channel.on("error", () => void reconnect(model));
  await channel.assertQueue(`${queue}.failed`, quorum());
  await channel.assertQueue(`${queue}.retry`, quorum(queue, { "x-message-ttl": retryDelayMs }));
  await channel.assertQueue(queue, quorum(`${queue}.retry`));
  for (const [exchange, keys] of Object.entries(sources)) {
    await channel.assertExchange(exchange, "topic", { durable: true });
    for (const key of keys) await channel.bindQueue(queue, exchange, key);
  }
  await channel.prefetch(1);
  const { consumerTag } = await channel.consume(queue, (message) => {
    if (!message) return void reconnect(model);
    current = withRequestId(message.properties.correlationId, () => process(channel, events, message))
      .catch(() => logger.error("Event handling was interrupted"));
  });
  cancel = () => channel.cancel(consumerTag);
};

export const stopConsuming = async (): Promise<void> => {
  try { await cancel?.(); } catch { logger.info("RabbitMQ was already disconnected"); }
  await current;
  await connection?.close();
};

export const consumeEvents = async (events: EventQueue): Promise<void> => {
  connection = await connect(getRabbitMqUrl(), {
    recovery: { waitForConnect: false, maxDelay: 10000, setup: (model: ChannelModel) => consume(model, events) },
  });
  connection.on("connect", () => logger.info("Receiving events"));
  connection.on("error", () => logger.error("RabbitMQ event connection failed"));
};

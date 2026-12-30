import { ChannelModel, connect, ConfirmChannel, ConsumeMessage } from "amqplib";
import { ZodError } from "zod";
import { getRabbitMqUrl } from "../utils/config";

interface EventQueue {
  queue: string;
  sources: Record<string, string[]>;
  handle: (event: unknown) => Promise<void>;
}

const retryDelayMs = 10 * 1000;
const maxAttempts = 360;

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
      { persistent: true, contentType: "application/json", messageId: message.properties.messageId },
      (error: unknown) => error ? reject(error) : resolve());
  });

const reconnect = async (model: ChannelModel): Promise<void> => {
  try { await model.close(); } catch { console.error("RabbitMQ connection already closed"); }
};

const process = async (
  channel: ConfirmChannel, { queue, handle }: EventQueue, message: ConsumeMessage
): Promise<void> => {
  try {
    await handle(JSON.parse(message.content.toString()));
  } catch (error: unknown) {
    const malformed = error instanceof ZodError || error instanceof SyntaxError;
    console.error("Event could not be handled", message.properties.messageId, error instanceof Error ? error.name : "Unknown error");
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
  await channel.consume(queue, (message) => {
    if (!message) return void reconnect(model);
    process(channel, events, message).catch(() => console.error("Event handling was interrupted"));
  });
};

export const consumeEvents = async (events: EventQueue): Promise<void> => {
  const connection = await connect(getRabbitMqUrl(), {
    recovery: { waitForConnect: false, maxDelay: 10000, setup: (model: ChannelModel) => consume(model, events) },
  });
  connection.on("connect", () => console.log("Receiving events"));
  connection.on("error", () => console.error("RabbitMQ event connection failed"));
};

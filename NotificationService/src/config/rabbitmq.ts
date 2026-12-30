import { connect, ConfirmChannel, RecoveringChannelModel } from "amqplib";
import { getRabbitMqUrl } from "../utils/config";

export const notificationExchange = "munchmap.notifications";

let connection: RecoveringChannelModel | undefined;
let channel: Promise<ConfirmChannel> | undefined;

const openChannel = async (source: RecoveringChannelModel): Promise<ConfirmChannel> => {
  const opened = await source.createConfirmChannel();
  opened.on("error", () => console.error("RabbitMQ channel failed"));
  opened.on("close", () => { channel = undefined; });
  await opened.assertExchange(notificationExchange, "topic", { durable: true });
  return opened;
};

export const connectRabbitMq = async (): Promise<void> => {
  connection = await connect(getRabbitMqUrl(), { recovery: { waitForConnect: false, maxDelay: 10000 } });
  connection.on("connect", () => console.log("RabbitMQ connected successfully"));
  connection.on("connect-failed", () => console.error("RabbitMQ unavailable, retrying"));
  connection.on("error", () => console.error("RabbitMQ connection failed"));
};

export const isRabbitMqEnabled = (): boolean => connection !== undefined;

export const publishEvent = async (routingKey: string, messageId: string, body: object): Promise<void> => {
  if (!connection) throw new Error("RabbitMQ is not configured");
  channel ??= openChannel(connection).catch((error: unknown) => {
    channel = undefined;
    throw error;
  });
  const openedChannel = await channel;
  await new Promise<void>((resolve, reject) => {
    openedChannel.publish(notificationExchange, routingKey, Buffer.from(JSON.stringify(body)),
      { persistent: true, contentType: "application/json", messageId },
      (error: unknown) => error ? reject(error) : resolve());
  });
};

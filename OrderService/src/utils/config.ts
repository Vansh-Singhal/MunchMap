export const getMongoDbName = (): string => process.env.MONGO_DB_NAME?.trim() || "orderdb";

export const getMongoUri = (): string => {
  if (process.env.MONGO_URI?.trim()) return process.env.MONGO_URI.trim();
  const { MONGO_USERNAME, MONGO_PASSWORD } = process.env;
  if (!MONGO_USERNAME || !MONGO_PASSWORD) {
    throw new Error("Set MONGO_URI or MONGO_USERNAME and MONGO_PASSWORD");
  }
  return `mongodb://${encodeURIComponent(MONGO_USERNAME)}:${encodeURIComponent(MONGO_PASSWORD)}@mongo-db:27017/${encodeURIComponent(getMongoDbName())}?authSource=admin`;
};

export const getPort = (): number => {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  return port;
};

export const getOrderLimit = (): number => {
  const limit = Number(process.env.ORDER_LIMIT_PER_MINUTE || 10);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid ORDER_LIMIT_PER_MINUTE");
  return limit;
};

export const getPaymentMinutes = (): number => {
  const minutes = Number(process.env.ORDER_PAYMENT_MINUTES || 15);
  if (!Number.isSafeInteger(minutes) || minutes < 1) throw new Error("Invalid ORDER_PAYMENT_MINUTES");
  return minutes;
};

const getServiceUrl = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  if (!["http:", "https:"].includes(new URL(value).protocol)) throw new Error(`Invalid ${name}`);
  return value.replace(/\/$/, "");
};

export const getVendorServiceUrl = (): string => getServiceUrl("VENDOR_SERVICE_URL");
export const getMenuServiceUrl = (): string => getServiceUrl("MENU_SERVICE_URL");

export const getRabbitMqUrl = (): string => {
  const value = process.env.RABBITMQ_URL;
  if (!value) throw new Error("RABBITMQ_URL is required");
  if (!["amqp:", "amqps:"].includes(new URL(value).protocol)) throw new Error("Invalid RABBITMQ_URL");
  return value;
};

export const getMongoDbName = (): string => process.env.MONGO_DB_NAME?.trim() || "menudb";

export const getMongoUri = (): string => {
  if (process.env.MONGO_URI?.trim()) return process.env.MONGO_URI.trim();
  const { MONGO_USERNAME, MONGO_PASSWORD } = process.env;
  if (!MONGO_USERNAME || !MONGO_PASSWORD) {
    throw new Error("Set MONGO_URI or MONGO_USERNAME and MONGO_PASSWORD");
  }
  return `mongodb://${encodeURIComponent(MONGO_USERNAME)}:${encodeURIComponent(MONGO_PASSWORD)}@mongo-db:27017/${encodeURIComponent(getMongoDbName())}?authSource=admin`;
};

export const getCacheSeconds = (): number => {
  const seconds = Number(process.env.CACHE_SECONDS || 60);
  if (!Number.isSafeInteger(seconds) || seconds < 1) throw new Error("Invalid CACHE_SECONDS");
  return seconds;
};

export const getPort = (): number => {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  return port;
};

export const getVendorServiceUrl = (): string => {
  const value = process.env.VENDOR_SERVICE_URL;
  if (!value) throw new Error("VENDOR_SERVICE_URL is required");
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Invalid VENDOR_SERVICE_URL");
  return value.replace(/\/$/, "");
};

export const getRabbitMqUrl = (): string => {
  const value = process.env.RABBITMQ_URL;
  if (!value) throw new Error("RABBITMQ_URL is required");
  if (!["amqp:", "amqps:"].includes(new URL(value).protocol)) throw new Error("Invalid RABBITMQ_URL");
  return value;
};

export const getMongoDbName = (): string => process.env.MONGO_DB_NAME?.trim() || "notificationdb";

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

const getServiceUrl = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  if (!["http:", "https:"].includes(new URL(value).protocol)) throw new Error(`Invalid ${name}`);
  return value.replace(/\/$/, "");
};

export const getVendorServiceUrl = (): string => getServiceUrl("VENDOR_SERVICE_URL");
export const getUserServiceUrl = (): string => getServiceUrl("USER_SERVICE_URL");

export const getRabbitMqUrl = (): string => {
  const value = process.env.RABBITMQ_URL;
  if (!value) throw new Error("RABBITMQ_URL is required");
  if (!["amqp:", "amqps:"].includes(new URL(value).protocol)) throw new Error("Invalid RABBITMQ_URL");
  return value;
};

export const getServiceKey = (): string => {
  const key = process.env.NOTIFICATION_SERVICE_KEY;
  if (!key) throw new Error("NOTIFICATION_SERVICE_KEY is required");
  return key;
};

export const getMailSettings = (): { url: string; from: string } | undefined => {
  const { SMTP_URL: url, MAIL_FROM: from } = process.env;
  if (!url) return undefined;
  if (!["smtp:", "smtps:"].includes(new URL(url).protocol)) throw new Error("Invalid SMTP_URL");
  if (!from) throw new Error("MAIL_FROM is required with SMTP_URL");
  return { url, from };
};

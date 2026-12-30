// Startup errors of this kind are safe to log: they name a setting but never show its value.
export class SettingError extends Error {}

export const getMongoDbName = (): string => process.env.MONGO_DB_NAME?.trim() || "notificationdb";

export const getMongoUri = (): string => {
  if (process.env.MONGO_URI?.trim()) return process.env.MONGO_URI.trim();
  const { MONGO_USERNAME, MONGO_PASSWORD } = process.env;
  if (!MONGO_USERNAME || !MONGO_PASSWORD) {
    throw new SettingError("Set MONGO_URI or MONGO_USERNAME and MONGO_PASSWORD");
  }
  return `mongodb://${encodeURIComponent(MONGO_USERNAME)}:${encodeURIComponent(MONGO_PASSWORD)}@mongo-db:27017/${encodeURIComponent(getMongoDbName())}?authSource=admin`;
};

export const getPort = (): number => {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SettingError("PORT must be an integer between 1 and 65535");
  }
  return port;
};

const getServiceUrl = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new SettingError(`${name} is required`);
  if (!["http:", "https:"].includes(new URL(value).protocol)) throw new SettingError(`Invalid ${name}`);
  return value.replace(/\/$/, "");
};

export const getVendorServiceUrl = (): string => getServiceUrl("VENDOR_SERVICE_URL");
export const getUserServiceUrl = (): string => getServiceUrl("USER_SERVICE_URL");

export const getRabbitMqUrl = (): string => {
  const value = process.env.RABBITMQ_URL;
  if (!value) throw new SettingError("RABBITMQ_URL is required");
  if (!["amqp:", "amqps:"].includes(new URL(value).protocol)) throw new SettingError("Invalid RABBITMQ_URL");
  return value;
};

export const getServiceKey = (): string => {
  const key = process.env.NOTIFICATION_SERVICE_KEY;
  if (!key) throw new SettingError("NOTIFICATION_SERVICE_KEY is required");
  return key;
};

export const getMailSettings = (): { url: string; from: string } | undefined => {
  const { SMTP_URL: url, MAIL_FROM: from } = process.env;
  if (!url) return undefined;
  if (!["smtp:", "smtps:"].includes(new URL(url).protocol)) throw new SettingError("Invalid SMTP_URL");
  if (!from) throw new SettingError("MAIL_FROM is required with SMTP_URL");
  return { url, from };
};

// Local fallback secrets are public in this repository, so production refuses to start with them.
export const checkSecrets = (): void => {
  const { JWT_KEY, JWT_PREVIOUS_KEY } = process.env;
  if (!JWT_KEY) throw new SettingError("JWT_KEY is required");
  if (process.env.NODE_ENV !== "production") return;
  for (const [name, value] of Object.entries(process.env)) {
    if (value?.includes("munchmap-local")) throw new SettingError(`${name} still has its local development value`);
  }
  if ([JWT_KEY, JWT_PREVIOUS_KEY].some((key) => key && key.length < 32)) {
    throw new SettingError("JWT keys must have at least 32 characters");
  }
};

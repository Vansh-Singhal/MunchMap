export const getMongoDbName = (): string => process.env.MONGO_DB_NAME?.trim() || "paymentdb";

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

export const getOrderServiceUrl = (): string => getServiceUrl("ORDER_SERVICE_URL");

export const getRabbitMqUrl = (): string => {
  const value = process.env.RABBITMQ_URL;
  if (!value) throw new Error("RABBITMQ_URL is required");
  if (!["amqp:", "amqps:"].includes(new URL(value).protocol)) throw new Error("Invalid RABBITMQ_URL");
  return value;
};

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

export const getProviderName = (): "sandbox" | "razorpay" => {
  const name = required("PAYMENT_PROVIDER");
  if (name !== "sandbox" && name !== "razorpay") throw new Error("PAYMENT_PROVIDER must be sandbox or razorpay");
  return name;
};

export const getRazorpaySettings = () => {
  const keyId = required("RAZORPAY_KEY_ID");
  if (!keyId.startsWith("rzp_test_") && process.env.ALLOW_LIVE_PAYMENTS !== "true") {
    throw new Error("Only Razorpay test keys are accepted unless ALLOW_LIVE_PAYMENTS is true");
  }
  return { keyId, keySecret: required("RAZORPAY_KEY_SECRET"), webhookSecret: required("RAZORPAY_WEBHOOK_SECRET") };
};

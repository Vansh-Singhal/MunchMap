import { CookieOptions, Response } from "express";

export const getMongoDbName = (): string => process.env.MONGO_DB_NAME?.trim() || "userdb";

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

const wholeNumber = (name: string, fallback: number, minimum: number): number => {
  const value = Number(process.env[name] || fallback);
  if (!Number.isSafeInteger(value) || value < minimum) throw new Error(`Invalid ${name}`);
  return value;
};

export const getTrustedProxies = (): number => wholeNumber("TRUST_PROXY", 0, 0);

export const getAttemptLimits = () => ({
  loginPerVisitor: wholeNumber("LOGIN_LIMIT_PER_VISITOR", 5, 1),
  loginPerEmail: wholeNumber("LOGIN_LIMIT_PER_EMAIL", 30, 1),
  registration: wholeNumber("REGISTRATION_LIMIT", 100, 1),
  password: wholeNumber("PASSWORD_LIMIT", 5, 1),
});

export const tokenCookieOptions: CookieOptions = {
  httpOnly: true, sameSite: "none", secure: true,
};

export const setLoginCookie = (res: Response, token: string): Response =>
  res.cookie("token", token, { ...tokenCookieOptions, maxAge: 24 * 60 * 60 * 1000 });

export const getRabbitMqUrl = (): string => {
  const value = process.env.RABBITMQ_URL;
  if (!value) throw new Error("RABBITMQ_URL is required");
  if (!["amqp:", "amqps:"].includes(new URL(value).protocol)) throw new Error("Invalid RABBITMQ_URL");
  return value;
};

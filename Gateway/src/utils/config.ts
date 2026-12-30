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

export const getAllowedOrigins = (): string[] =>
  (process.env.ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean)
    .map((origin) => {
      if (new URL(origin).origin !== origin) throw new Error("ALLOWED_ORIGINS entries need the form https://host");
      return origin;
    });

export const getTrustedProxies = (): number => wholeNumber("TRUST_PROXY", 0, 0);

export const getRequestLimit = (): number => wholeNumber("REQUEST_LIMIT_PER_MINUTE", 3000, 1);

export const queryLimits = { depth: 8, operations: 10, fields: 500, tokens: 1000 };

export const subscriptionsPerConnection = 20;

export const nestedMenuLimit = 10;

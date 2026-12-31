// Startup errors of this kind are safe to log: they name a setting but never show its value.
export class SettingError extends Error {}

export const getPort = (): number => {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SettingError("PORT must be an integer between 1 and 65535");
  }
  return port;
};

const wholeNumber = (name: string, fallback: number, minimum: number): number => {
  const value = Number(process.env[name] || fallback);
  if (!Number.isSafeInteger(value) || value < minimum) throw new SettingError(`Invalid ${name}`);
  return value;
};

export const getAllowedOrigins = (): string[] =>
  (process.env.ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean)
    .map((origin) => {
      if (new URL(origin).origin !== origin) throw new SettingError("ALLOWED_ORIGINS entries need the form https://host");
      return origin;
    });

export const getTrustedProxies = (): number => wholeNumber("TRUST_PROXY", 0, 0);

export const getRequestLimit = (): number => wholeNumber("REQUEST_LIMIT_PER_MINUTE", 3000, 1);

export const queryLimits = { depth: 8, operations: 10, fields: 500, tokens: 1000 };

export const subscriptionsPerConnection = 20;

export const nestedMenuLimit = 10;

// Local fallback secrets are public in this repository, so production refuses to start with them.
export const checkSecrets = (): void => {
  if (process.env.NODE_ENV !== "production") return;
  for (const [name, value] of Object.entries(process.env)) {
    if (value?.includes("munchmap-local")) throw new SettingError(`${name} still has its local development value`);
  }
};

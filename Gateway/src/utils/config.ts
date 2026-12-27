export const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;

export const getAllowedWebSocketOrigins = (): string[] =>
  (process.env.WS_ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean);

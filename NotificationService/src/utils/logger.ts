import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import pino from "pino";

const requests = new AsyncLocalStorage<string>();
const requestIdPattern = /^[\w-]{8,64}$/;

// Log IDs and error names only: messages and bodies can contain personal data or credentials.
export const logger = pino({
  base: { service: "notification-service" },
  level: process.env.LOG_LEVEL || "info",
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (level) => ({ level }) },
  mixin: () => ({ requestId: requests.getStore() }),
});

export const getRequestId = (): string => requests.getStore() ?? randomUUID();

export const withRequestId = <T>(requestId: unknown, run: () => T): T =>
  requests.run(typeof requestId === "string" && requestIdPattern.test(requestId) ? requestId : randomUUID(), run);

export const errorName = (error: unknown): string => error instanceof Error ? error.name : "Unknown error";

export const eventDetails = (event: unknown): object => typeof event === "object" && event !== null
  ? Object.fromEntries(Object.entries(event).filter(([name]) => name === "type" || name.endsWith("Id"))) : {};

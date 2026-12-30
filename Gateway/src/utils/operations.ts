import { createServer, Server } from "node:http";
import { collectDefaultMetrics, Gauge, Histogram, register } from "@prometheus-io/client";
import { errorName, logger } from "./logger";

const stopLimitMs = 20 * 1000;
let state: "starting" | "ready" | "stopping" = "starting";

export const requestDuration = new Histogram({
  name: "http_request_duration_seconds", help: "Time to answer requests",
  labelNames: ["method", "route", "status"], buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
});

// Health and metrics have their own port, so publishing the API never exposes them.
export const startOperations = (canServe: () => Promise<boolean>): Server | undefined => {
  const port = Number(process.env.OPERATIONS_PORT || 0);
  if (!port) return undefined;
  const isReady = async (): Promise<boolean> => state === "ready" && await canServe();
  collectDefaultMetrics();
  new Gauge({
    name: "service_ready", help: "1 while the service can answer requests",
    async collect() { this.set(await isReady() ? 1 : 0); },
  });
  return createServer(async (req, res) => {
    try {
      if (req.url === "/health/live") return void res.end("live");
      if (req.url === "/health/ready") {
        const ready = await isReady();
        return void res.writeHead(ready ? 200 : 503).end(ready ? "ready" : "not ready");
      }
      if (req.url === "/metrics") {
        return void res.setHeader("Content-Type", register.contentType).end(await register.metrics());
      }
      res.writeHead(404).end();
    } catch (error: unknown) {
      logger.error({ reason: errorName(error) }, "Health or metrics unavailable");
      res.writeHead(500).end();
    }
  }).listen(port);
};

export const serveUntilStopped = (
  server: Server, close: () => Promise<unknown>, disconnect: () => void
): void => {
  state = "ready";
  const stop = async (signal: string): Promise<void> => {
    if (state === "stopping") return;
    state = "stopping";
    logger.info({ signal }, "Finishing current work before stopping");
    setTimeout(() => {
      logger.error("Stopped before all work was finished");
      process.exit(1);
    }, stopLimitMs);
    const closed = new Promise((resolve) => server.close(resolve));
    disconnect();
    await closed;
    await close();
    logger.info("Stopped");
    process.exit(0);
  };
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => {
      stop(signal).catch((error: unknown) => {
        logger.error({ reason: errorName(error) }, "Stopping failed");
        process.exit(1);
      });
    });
  }
};

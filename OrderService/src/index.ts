import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import mongoose from "mongoose";
dotenv.config({ quiet: true });

import { errorName, logger } from "./utils/logger";
import {
  checkSecrets, getMenuServiceUrl, getOrderLimit, getPaymentMinutes, getPort, getRabbitMqUrl, getVendorServiceUrl, SettingError,
} from "./utils/config";
import connectDB, { isDatabaseReady } from "./config/dbconfig";
import { consumeEvents, stopConsuming } from "./config/eventQueue";
import { closeRabbitMq, connectRabbitMq } from "./config/rabbitmq";
import { closeRedis, connectRedis } from "./config/redis";
import OrderDB from "./models/Order";
import { startOrderEventRetries } from "./utils/orderEvents";
import { handleEvent } from "./controllers/eventController";
import { startOrderExpiry } from "./utils/orderExpiry";
import router from "./routes/orderRouter";
import { logRequests } from "./middlewares/requestLog";
import { serveUntilStopped, startOperations } from "./utils/operations";

export const createApp = (): Express => {
  const app = express();
  app.use(logRequests);
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use("/api/orders", router);

  const handleRequestError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === "object" && error !== null && "status" in error
      ? error.status : undefined;
    if (status === 400 || status === 413 || status === 415) {
      res.status(status).json({ success: false, message: "Invalid request body" });
      return;
    }
    logger.error({ reason: errorName(error) }, "Order request failed");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  checkSecrets();
  getVendorServiceUrl();
  getMenuServiceUrl();
  getRabbitMqUrl();
  getOrderLimit();
  getPaymentMinutes();
  startOperations(isDatabaseReady);
  connectRedis();
  await connectDB();
  await OrderDB.init();
  await connectRabbitMq();
  startOrderEventRetries();
  startOrderExpiry();
  await consumeEvents({
    queue: "order-service.events", handle: handleEvent,
    sources: {
      "munchmap.users": ["user.deleted"], "munchmap.outlets": ["outlet.removed"], "munchmap.payments": ["payment.succeeded"],
    },
  });
  const server = createApp().listen(port, (error?: Error) => {
    if (error) throw error;
    logger.info(`Order service is running on port ${port}`);
  });
  serveUntilStopped(server, async () => {
    await stopConsuming();
    await closeRabbitMq();
    await mongoose.disconnect();
    closeRedis();
  });
};

if (require.main === module) {
  start().catch((error: unknown) => {
    logger.error({ reason: error instanceof SettingError ? error.message : errorName(error) }, "Order service startup failed");
    process.exitCode = 1;
  });
}

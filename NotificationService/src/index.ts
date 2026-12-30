import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import mongoose from "mongoose";
dotenv.config({ quiet: true });

import { errorName, logger } from "./utils/logger";
import {
  checkSecrets, getMailSettings, getPort, getRabbitMqUrl, getServiceKey, getUserServiceUrl, getVendorServiceUrl, SettingError,
} from "./utils/config";
import connectDB, { isDatabaseReady } from "./config/dbconfig";
import { consumeEvents, stopConsuming } from "./config/eventQueue";
import { connectMailer } from "./config/mailer";
import { closeRabbitMq, connectRabbitMq } from "./config/rabbitmq";
import { closeRedis, connectRedis } from "./config/redis";
import { handleEvent } from "./controllers/eventController";
import NotificationDB from "./models/Notification";
import router from "./routes/notificationRoutes";
import { startEmailSender } from "./utils/emailSender";
import { startNotificationEventRetries } from "./utils/notificationEvents";
import { logRequests } from "./middlewares/requestLog";
import { serveUntilStopped, startOperations } from "./utils/operations";

export const createApp = (): Express => {
  const app = express();
  app.use(logRequests);
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use("/api/notifications", router);

  const handleRequestError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === "object" && error !== null && "status" in error
      ? error.status : undefined;
    if (status === 400 || status === 413 || status === 415) {
      res.status(status).json({ success: false, message: "Invalid request body" });
      return;
    }
    logger.error({ reason: errorName(error) }, "Notification request failed");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  checkSecrets();
  getUserServiceUrl();
  getVendorServiceUrl();
  getServiceKey();
  getRabbitMqUrl();
  getMailSettings();
  startOperations(isDatabaseReady);
  connectRedis();
  connectMailer();
  await connectDB();
  await NotificationDB.init();
  await connectRabbitMq();
  startNotificationEventRetries();
  startEmailSender();
  await consumeEvents({
    queue: "notification-service.events", handle: handleEvent,
    sources: {
      "munchmap.orders": ["order.confirmed", "order.accepted", "order.completed", "order.cancelled"],
      "munchmap.outlets": ["outlet.approved", "outlet.rejected"],
      "munchmap.payments": ["payment.refunded"],
      "munchmap.users": ["user.deleted", "user.password_changed"],
    },
  });
  const server = createApp().listen(port, (error?: Error) => {
    if (error) throw error;
    logger.info(`Notification service is running on port ${port}`);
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
    logger.error({ reason: error instanceof SettingError ? error.message : errorName(error) }, "Notification service startup failed");
    process.exitCode = 1;
  });
}

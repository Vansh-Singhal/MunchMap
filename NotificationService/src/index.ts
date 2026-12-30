import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config();

import { getMailSettings, getPort, getRabbitMqUrl, getServiceKey, getUserServiceUrl, getVendorServiceUrl } from "./utils/config";
import connectDB from "./config/dbconfig";
import { consumeEvents } from "./config/eventQueue";
import { connectMailer } from "./config/mailer";
import { connectRabbitMq } from "./config/rabbitmq";
import { connectRedis } from "./config/redis";
import { handleEvent } from "./controllers/eventController";
import NotificationDB from "./models/Notification";
import router from "./routes/notificationRoutes";
import { startEmailSender } from "./utils/emailSender";
import { startNotificationEventRetries } from "./utils/notificationEvents";

export const createApp = (): Express => {
  const app = express();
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
    console.error("Notification request failed", error instanceof Error ? error.name : "Unknown error");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  if (!process.env.JWT_KEY) throw new Error("JWT_KEY is required");
  getUserServiceUrl();
  getVendorServiceUrl();
  getServiceKey();
  getRabbitMqUrl();
  getMailSettings();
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
      "munchmap.payments": ["payment.refunded"],
      "munchmap.users": ["user.deleted", "user.password_changed"],
    },
  });
  createApp().listen(port, () => {
    console.log(`Notification service is running on port ${port}`);
  });
};

if (require.main === module) {
  start().catch((error: unknown) => {
    console.error("Notification service startup failed", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
  });
}

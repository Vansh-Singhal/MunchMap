import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config();

import { getCacheSeconds, getPort, getRabbitMqUrl } from "./utils/config";
import { startOutletEventRetries } from "./utils/outletEvents";
import connectDB from "./config/dbconfig";
import { consumeEvents } from "./config/eventQueue";
import { connectRabbitMq } from "./config/rabbitmq";
import { connectRedis } from "./config/redis";
import { reportCacheUse } from "./utils/publicCache";
import { handleUserDeleted } from "./controllers/eventController";
import router from "./routes/vendorRoutes";

export const createApp = (): Express => {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use("/api/vendor", router);

  const handleRequestError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === "object" && error !== null && "status" in error
      ? error.status : undefined;
    if (status === 400 || status === 413 || status === 415) {
      res.status(status).json({ success: false, message: "Invalid request body" });
      return;
    }
    console.error("Vendor request failed", error instanceof Error ? error.name : "Unknown error");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  if (!process.env.JWT_KEY) throw new Error("JWT_KEY is required");
  getCacheSeconds();
  getRabbitMqUrl();
  connectRedis();
  reportCacheUse();
  await connectDB();
  await connectRabbitMq();
  startOutletEventRetries();
  await consumeEvents({
    queue: "vendor-service.events", sources: { "munchmap.users": ["user.deleted"] }, handle: handleUserDeleted,
  });
  createApp().listen(port, () => {
    console.log(`Vendor service is running on port ${port}`);
  });
};

if (require.main === module) {
  start().catch((error: unknown) => {
    // Database errors can contain connection credentials; avoid printing them.
    console.error("Vendor service startup failed", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
  });
}

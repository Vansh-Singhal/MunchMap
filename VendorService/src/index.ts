import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import mongoose from "mongoose";
dotenv.config({ quiet: true });

import { errorName, logger } from "./utils/logger";
import {
  checkSecrets, getCacheSeconds, getPort, getRabbitMqUrl, SettingError,
} from "./utils/config";
import { startOutletEventRetries } from "./utils/outletEvents";
import connectDB, { isDatabaseReady } from "./config/dbconfig";
import { consumeEvents, stopConsuming } from "./config/eventQueue";
import { closeRabbitMq, connectRabbitMq } from "./config/rabbitmq";
import { closeRedis, connectRedis } from "./config/redis";
import { reportCacheUse } from "./utils/publicCache";
import { handleUserDeleted } from "./controllers/eventController";
import VendorDB from "./models/Vendor";
import { approveExistingOutlets } from "./utils/existingOutlets";
import router from "./routes/vendorRoutes";
import { logRequests } from "./middlewares/requestLog";
import { serveUntilStopped, startOperations } from "./utils/operations";

export const createApp = (): Express => {
  const app = express();
  app.use(logRequests);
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
    logger.error({ reason: errorName(error) }, "Vendor request failed");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  checkSecrets();
  getCacheSeconds();
  getRabbitMqUrl();
  startOperations(isDatabaseReady);
  connectRedis();
  reportCacheUse();
  await connectDB();
  await VendorDB.init();
  await approveExistingOutlets();
  await connectRabbitMq();
  startOutletEventRetries();
  await consumeEvents({
    queue: "vendor-service.events", sources: { "munchmap.users": ["user.deleted"] }, handle: handleUserDeleted,
  });
  const server = createApp().listen(port, (error?: Error) => {
    if (error) throw error;
    logger.info(`Vendor service is running on port ${port}`);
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
    logger.error({ reason: error instanceof SettingError ? error.message : errorName(error) }, "Vendor service startup failed");
    process.exitCode = 1;
  });
}

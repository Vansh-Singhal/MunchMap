import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import mongoose from "mongoose";
dotenv.config({ quiet: true });

import { errorName, logger } from "./utils/logger";
import {
  checkSecrets, getPort, getRabbitMqUrl, getTrustedProxies, SettingError,
} from "./utils/config";
import { closeRabbitMq, connectRabbitMq } from "./config/rabbitmq";
import { closeRedis, connectRedis } from "./config/redis";
import { startAccountEventRetries } from "./utils/accountEvents";
import connectDB, { isDatabaseReady } from "./config/dbconfig";
import UserDB from "./models/User";
import authRoutes from "./routes/authRoutes";
import userRoutes from "./routes/userRoutes";
import adminRoutes from "./routes/adminRoutes";
import internalRoutes from "./routes/internalRoutes";
import { logRequests } from "./middleware/requestLog";
import { serveUntilStopped, startOperations } from "./utils/operations";

export const createApp = (): Express => {
  const app = express();
  app.use(logRequests);
  app.set("trust proxy", getTrustedProxies());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use("/api/auth", authRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/internal", internalRoutes);

  const handleRequestError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === "object" && error !== null && "status" in error
      ? error.status : undefined;
    if (status === 400 || status === 413 || status === 415) {
      res.status(status).json({ success: false, message: "Invalid request body" });
      return;
    }
    logger.error({ reason: errorName(error) }, "User request failed");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  checkSecrets();
  getRabbitMqUrl();
  startOperations(isDatabaseReady);
  connectRedis();
  await connectDB();
  await UserDB.init();
  await connectRabbitMq();
  startAccountEventRetries();
  const server = createApp().listen(port, (error?: Error) => {
    if (error) throw error;
    logger.info(`User service is running on port ${port}`);
  });
  serveUntilStopped(server, async () => {
    await closeRabbitMq();
    await mongoose.disconnect();
    closeRedis();
  });
};

if (require.main === module) {
  start().catch((error: unknown) => {
    logger.error({ reason: error instanceof SettingError ? error.message : errorName(error) }, "User service startup failed");
    process.exitCode = 1;
  });
}

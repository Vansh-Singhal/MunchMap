import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config();

import { getCacheSeconds, getPort, getRabbitMqUrl, getVendorServiceUrl } from "./utils/config";
import { startMenuEventRetries } from "./utils/menuEvents";
import connectDB from "./config/dbconfig";
import { connectRabbitMq } from "./config/rabbitmq";
import { connectRedis } from "./config/redis";
import { reportCacheUse } from "./utils/publicCache";
import router from "./routes/menuRoutes";

export const createApp = (): Express => {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use("/api/menu", router);

  const handleRequestError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === "object" && error !== null && "status" in error
      ? error.status : undefined;
    if (status === 400 || status === 413 || status === 415) {
      res.status(status).json({ success: false, message: "Invalid request body" });
      return;
    }
    console.error("Menu request failed", error instanceof Error ? error.name : "Unknown error");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  if (!process.env.JWT_KEY) throw new Error("JWT_KEY is required");
  getVendorServiceUrl();
  getCacheSeconds();
  getRabbitMqUrl();
  connectRedis();
  reportCacheUse();
  await connectDB();
  await connectRabbitMq();
  startMenuEventRetries();
  createApp().listen(port, () => {
    console.log(`Menu service is running on port ${port}`);
  });
};

if (require.main === module) {
  start().catch((error: unknown) => {
    // Database errors can contain connection credentials; avoid printing them.
    console.error("Menu service startup failed", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
  });
}

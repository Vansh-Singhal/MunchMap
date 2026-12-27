import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import cors from "cors";
dotenv.config();

import { getMenuServiceUrl, getPort, getRabbitMqUrl, getVendorServiceUrl } from "./utils/config";
import connectDB from "./config/dbconfig";
import { connectRabbitMq } from "./config/rabbitmq";
import { startOrderEventRetries } from "./utils/orderEvents";
import router from "./routes/orderRouter";

export const createApp = (): Express => {
  const app = express();
  app.use(cors({ origin: "*", credentials: true }));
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
    console.error("Order request failed", error instanceof Error ? error.name : "Unknown error");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  if (!process.env.JWT_KEY) throw new Error("JWT_KEY is required");
  getVendorServiceUrl();
  getMenuServiceUrl();
  getRabbitMqUrl();
  await connectDB();
  await connectRabbitMq();
  startOrderEventRetries();
  createApp().listen(port, () => {
    console.log(`Order service is running on port ${port}`);
  });
};

if (require.main === module) {
  start().catch((error: unknown) => {
    console.error("Order service startup failed", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
  });
}

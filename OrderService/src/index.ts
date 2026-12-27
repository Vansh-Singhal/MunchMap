import express, { Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import cors from "cors";
dotenv.config();

import { getPort } from "./utils/config";
import connectDB from "./config/dbconfig";
import router from "./routes/orderRouter";

export const createApp = (): Express => {
  const app = express();
  app.use(cors({ origin: "*", credentials: true }));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use("/api/orders", router);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  if (!process.env.JWT_KEY) throw new Error("JWT_KEY is required");
  await connectDB();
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

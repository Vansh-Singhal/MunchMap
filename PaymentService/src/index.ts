import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config();

import { getOrderServiceUrl, getPort, getRabbitMqUrl } from "./utils/config";
import connectDB from "./config/dbconfig";
import { consumeEvents } from "./config/eventQueue";
import { connectRabbitMq } from "./config/rabbitmq";
import { connectRedis } from "./config/redis";
import { handleOrderClosed } from "./controllers/eventController";
import PaymentDB from "./models/Payment";
import { getProvider } from "./providers";
import paymentRoutes from "./routes/paymentRoutes";
import webhookRoutes from "./routes/webhookRoutes";
import { startPaymentChecks } from "./utils/missedPayments";
import { startPaymentEventRetries } from "./utils/paymentEvents";
import { startRefundRetries } from "./utils/refunds";

export const createApp = (): Express => {
  const app = express();
  app.use("/api/payments/webhooks", webhookRoutes);
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use("/api/payments", paymentRoutes);

  const handleRequestError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === "object" && error !== null && "status" in error
      ? error.status : undefined;
    if (status === 400 || status === 413 || status === 415) {
      res.status(status).json({ success: false, message: "Invalid request body" });
      return;
    }
    console.error("Payment request failed", error instanceof Error ? error.name : "Unknown error");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  if (!process.env.JWT_KEY) throw new Error("JWT_KEY is required");
  getOrderServiceUrl();
  getRabbitMqUrl();
  console.log(`Payment provider: ${getProvider().name}`);
  connectRedis();
  await connectDB();
  await PaymentDB.init();
  await connectRabbitMq();
  startPaymentEventRetries();
  startRefundRetries();
  startPaymentChecks();
  await consumeEvents({
    queue: "payment-service.events", handle: handleOrderClosed,
    sources: { "munchmap.orders": ["order.cancelled", "order.payment_rejected"] },
  });
  createApp().listen(port, () => {
    console.log(`Payment service is running on port ${port}`);
  });
};

if (require.main === module) {
  start().catch((error: unknown) => {
    console.error("Payment service startup failed", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
  });
}

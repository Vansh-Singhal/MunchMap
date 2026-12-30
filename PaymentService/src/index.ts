import express, { ErrorRequestHandler, Express } from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import mongoose from "mongoose";
dotenv.config({ quiet: true });

import { errorName, logger } from "./utils/logger";
import {
  checkSecrets, getOrderServiceUrl, getPort, getRabbitMqUrl, SettingError,
} from "./utils/config";
import connectDB, { isDatabaseReady } from "./config/dbconfig";
import { consumeEvents, stopConsuming } from "./config/eventQueue";
import { closeRabbitMq, connectRabbitMq } from "./config/rabbitmq";
import { closeRedis, connectRedis } from "./config/redis";
import { handleOrderClosed } from "./controllers/eventController";
import PaymentDB from "./models/Payment";
import { getProvider } from "./providers";
import paymentRoutes from "./routes/paymentRoutes";
import webhookRoutes from "./routes/webhookRoutes";
import { startPaymentChecks } from "./utils/missedPayments";
import { reportPaymentsNeedingAttention } from "./utils/paymentMetrics";
import { startPaymentEventRetries } from "./utils/paymentEvents";
import { startRefundRetries } from "./utils/refunds";
import { logRequests } from "./middlewares/requestLog";
import { serveUntilStopped, startOperations } from "./utils/operations";

export const createApp = (): Express => {
  const app = express();
  app.use(logRequests);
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
    logger.error({ reason: errorName(error) }, "Payment request failed");
    res.status(500).json({ success: false, message: "Internal server error" });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  checkSecrets();
  getOrderServiceUrl();
  getRabbitMqUrl();
  logger.info(`Payment provider: ${getProvider().name}`);
  startOperations(isDatabaseReady);
  reportPaymentsNeedingAttention();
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
  const server = createApp().listen(port, (error?: Error) => {
    if (error) throw error;
    logger.info(`Payment service is running on port ${port}`);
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
    logger.error({ reason: error instanceof SettingError ? error.message : errorName(error) }, "Payment service startup failed");
    process.exitCode = 1;
  });
}

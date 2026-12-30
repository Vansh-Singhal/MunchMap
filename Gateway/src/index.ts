import express, { ErrorRequestHandler, Express } from "express";
import { createServer } from "http";
import cors from "cors";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config({ quiet: true });

import { errorName, logger } from "./utils/logger";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@as-integrations/express5";
import { createApolloGraphqlServer, createGraphqlSchema } from "./graphql/createApolloGraphqlServer";
import { createSubscriptionServer } from "./graphql/createSubscriptionServer";
import { broadcastEvent } from "./graphql/utils/livePubSub";
import { consumeLiveEvents, stopLiveEvents } from "./config/rabbitmq";
import { traceServiceCalls } from "./config/httpClient";
import { closeRedis, connectRedis } from "./config/redis";
import { createRequestLimiter, limitRequests, RequestLimiter } from "./middlewares/requestLimit";
import { buildContext } from "./utils/context";
import {
  checkSecrets, getAllowedOrigins, getPort, SettingError,
} from "./utils/config";
import { logRequests } from "./middlewares/requestLog";
import { serveUntilStopped, startOperations } from "./utils/operations";

export const createApp = (apollo: ApolloServer, limit: RequestLimiter): Express => {
  const app = express();
  app.use(logRequests);
  app.use(cors({ origin: getAllowedOrigins(), credentials: true }));
  app.use(limitRequests(limit));
  app.use(express.json());
  app.use(cookieParser());
  app.use("/graphql", expressMiddleware(apollo, { context: buildContext }));

  const handleRequestError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === "object" && error !== null && "status" in error ? error.status : undefined;
    const invalid = status === 400 || status === 413 || status === 415;
    if (!invalid) logger.error({ reason: errorName(error) }, "Gateway request failed");
    res.status(invalid ? status : 500)
      .json({ errors: [{ message: invalid ? "Invalid request body" : "Internal server error" }] });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  checkSecrets();
  startOperations(async () => true);
  traceServiceCalls();
  connectRedis();
  const limit = createRequestLimiter();
  const schema = createGraphqlSchema();
  const apollo = await createApolloGraphqlServer(schema);
  await apollo.start();

  const server = createServer(createApp(apollo, limit));
  const subscriptions = createSubscriptionServer(server, schema, limit);
  await consumeLiveEvents(broadcastEvent);

  server.listen(port, () => {
    logger.info(`Gateway running on port ${port}`);
    serveUntilStopped(server, async () => {
      await stopLiveEvents();
      await apollo.stop();
      closeRedis();
    }, () => {
      subscriptions.close();
      for (const client of subscriptions.clients) client.close(1001, "Restarting");
    });
  });
};

if (require.main === module) {
  start().catch((error: unknown) => {
    logger.error({ reason: error instanceof SettingError ? error.message : errorName(error) }, "Gateway startup failed");
    process.exitCode = 1;
  });
}

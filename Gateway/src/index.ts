import express, { ErrorRequestHandler, Express } from "express";
import { createServer } from "http";
import cors from "cors";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config();

import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@as-integrations/express5";
import { createApolloGraphqlServer, createGraphqlSchema } from "./graphql/createApolloGraphqlServer";
import { createSubscriptionServer } from "./graphql/createSubscriptionServer";
import { broadcastOrderEvent } from "./graphql/utils/orderPubSub";
import { consumeOrderEvents } from "./config/rabbitmq";
import { connectRedis } from "./config/redis";
import { createRequestLimiter, limitRequests, RequestLimiter } from "./middlewares/requestLimit";
import { buildContext } from "./utils/context";
import { getAllowedOrigins, getPort } from "./utils/config";

export const createApp = (apollo: ApolloServer, limit: RequestLimiter): Express => {
  const app = express();
  app.use(cors({ origin: getAllowedOrigins(), credentials: true }));
  app.use(limitRequests(limit));
  app.use(express.json());
  app.use(cookieParser());
  app.use("/graphql", expressMiddleware(apollo, { context: buildContext }));

  const handleRequestError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === "object" && error !== null && "status" in error ? error.status : undefined;
    const invalid = status === 400 || status === 413 || status === 415;
    if (!invalid) console.error("Gateway request failed", error instanceof Error ? error.name : "Unknown error");
    res.status(invalid ? status : 500)
      .json({ errors: [{ message: invalid ? "Invalid request body" : "Internal server error" }] });
  };
  app.use(handleRequestError);
  return app;
};

const start = async (): Promise<void> => {
  const port = getPort();
  connectRedis();
  const limit = createRequestLimiter();
  const schema = createGraphqlSchema();
  const apollo = await createApolloGraphqlServer(schema);
  await apollo.start();

  const server = createServer(createApp(apollo, limit));
  createSubscriptionServer(server, schema, limit);
  await consumeOrderEvents(broadcastOrderEvent);

  server.listen(port, () => {
    console.log(`Gateway running on port ${port}`);
  });
};

if (require.main === module) {
  start().catch((error: unknown) => {
    console.error("Gateway startup failed", error instanceof Error ? error.name : "Unknown error");
    process.exitCode = 1;
  });
}

import express from "express";
import { createServer } from "http";
import cors from "cors";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config();

import { createApolloGraphqlServer, createGraphqlSchema } from "./graphql/createApolloGraphqlServer";
import { createSubscriptionServer } from "./graphql/createSubscriptionServer";
import { broadcastOrderEvent } from "./graphql/utils/orderPubSub";
import { consumeOrderEvents } from "./config/rabbitmq";
import { buildContext } from "./utils/context";
import { expressMiddleware } from "@as-integrations/express5";
import { PORT } from "./utils/config";


const app = express();

app.use(express.json());
app.use(cookieParser());

app.use(cors({
  origin: "*",
  credentials: true,
}));

const init = async () => {
  const schema = createGraphqlSchema();
  const apolloserver = await createApolloGraphqlServer(schema);
  await apolloserver.start();

  app.use(
    "/graphql",
    expressMiddleware(apolloserver, {
      context: async ({ req, res }) => {
        return buildContext({ req, res });
      },
    })
  );

  const server = createServer(app);
  createSubscriptionServer(server, schema);
  await consumeOrderEvents(broadcastOrderEvent);

  server.listen(PORT, () => {
    console.log(`Gateway running on port ${PORT}`);
  });
};

init();

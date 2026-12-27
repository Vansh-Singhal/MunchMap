import { IncomingMessage, Server } from "http";
import { parse as parseCookies } from "cookie";
import { getOperationAST, GraphQLError, GraphQLSchema, parse } from "graphql";
import { useServer } from "graphql-ws/lib/use/ws";
import { WebSocketServer } from "ws";
import { RequestIdentity } from "../utils/context";
import { getAllowedWebSocketOrigins } from "../utils/config";

const isAllowedOrigin = ({ headers: { origin, host } }: IncomingMessage): boolean =>
  !origin || origin.replace(/^https?:\/\//, "") === host || getAllowedWebSocketOrigins().includes(origin);

export const createSubscriptionServer = (server: Server, schema: GraphQLSchema): WebSocketServer => {
  const webSocketServer = new WebSocketServer({ server, path: "/graphql", maxPayload: 64 * 1024 });
  useServer({
    schema,
    context: ({ extra }): RequestIdentity => ({ cookies: parseCookies(extra.request.headers.cookie ?? "") }),
    onConnect: ({ extra }) => isAllowedOrigin(extra.request),
    onSubscribe: (_ctx, { payload }) => {
      const operation = getOperationAST(parse(payload.query), payload.operationName);
      return operation && operation.operation !== "subscription"
        ? [new GraphQLError("Only subscriptions are supported over WebSocket")] : undefined;
    },
  }, webSocketServer);
  return webSocketServer;
};

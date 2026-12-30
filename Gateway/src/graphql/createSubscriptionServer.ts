import { IncomingMessage, Server } from "http";
import { parse as parseCookies } from "cookie";
import { getOperationAST, GraphQLError, GraphQLSchema, parse, specifiedRules, validate } from "graphql";
import { useServer } from "graphql-ws/lib/use/ws";
import { WebSocketServer } from "ws";
import { RequestIdentity } from "../utils/context";
import { getAllowedOrigins, queryLimits, subscriptionsPerConnection } from "../utils/config";
import { RequestLimiter } from "../middlewares/requestLimit";
import { trackConnection } from "./utils/liveConnections";
import { limitQuerySize } from "./utils/queryLimits";

const isAllowedOrigin = ({ headers: { origin, host } }: IncomingMessage): boolean =>
  !origin || origin.replace(/^https?:\/\//, "") === host || getAllowedOrigins().includes(origin);

const findProblem = (query: string, operationName?: string | null): GraphQLError | undefined => {
  try {
    const operation = getOperationAST(parse(query, { maxTokens: queryLimits.tokens }), operationName);
    return operation && operation.operation !== "subscription"
      ? new GraphQLError("Only subscriptions are supported over WebSocket") : undefined;
  } catch (error: unknown) {
    return error instanceof GraphQLError ? error : new GraphQLError("Invalid query");
  }
};

export const createSubscriptionServer = (
  server: Server, schema: GraphQLSchema, limit: RequestLimiter
): WebSocketServer => {
  const webSocketServer = new WebSocketServer({ server, path: "/graphql", maxPayload: 64 * 1024 });
  useServer({
    schema,
    validate: (current, document) => validate(current, document, [...specifiedRules, limitQuerySize]),
    context: ({ extra }): RequestIdentity => ({
      cookies: parseCookies(extra.request.headers.cookie ?? ""), live: true,
    }),
    onConnect: async ({ extra }) => {
      if (!isAllowedOrigin(extra.request) || await limit(extra.request)) return false;
      trackConnection(extra.socket, { cookies: parseCookies(extra.request.headers.cookie ?? "") });
      return true;
    },
    onSubscribe: async ({ extra, subscriptions }, { payload }) => {
      if (Object.keys(subscriptions).length > subscriptionsPerConnection) {
        return [new GraphQLError(`Open at most ${subscriptionsPerConnection} subscriptions per connection`)];
      }
      if (await limit(extra.request)) return [new GraphQLError("Too many requests. Try again shortly.")];
      const problem = findProblem(payload.query, payload.operationName);
      return problem && [problem];
    },
  }, webSocketServer);
  return webSocketServer;
};

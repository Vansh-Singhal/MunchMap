import { ApolloServer } from "@apollo/server";
import { makeExecutableSchema } from "@graphql-tools/schema";
import { typeDefs } from "./schema/index";
import resolvers from "./resolvers";
import { limitQuerySize } from "./utils/queryLimits";
import { queryLimits } from "../utils/config";

export const createGraphqlSchema = () => makeExecutableSchema({ typeDefs, resolvers });

export const createApolloGraphqlServer = async (schema = createGraphqlSchema()) => new ApolloServer({
  schema,
  validationRules: [limitQuerySize],
  parseOptions: { maxTokens: queryLimits.tokens },
});

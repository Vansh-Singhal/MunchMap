import { ApolloServer } from "@apollo/server";
import { makeExecutableSchema } from "@graphql-tools/schema";
import { typeDefs } from "./schema/index";
import resolvers from "./resolvers";

export const createGraphqlSchema = () => makeExecutableSchema({ typeDefs, resolvers });

export const createApolloGraphqlServer = async (schema = createGraphqlSchema()) => new ApolloServer({ schema });

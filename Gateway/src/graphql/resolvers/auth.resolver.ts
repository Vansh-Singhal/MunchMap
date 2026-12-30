import {
  BasicResponse,
  InputWrapper,
  LoginUserInput,
  RegisterUserInput,
  AuthResponse,
} from "../../types/user.types";
import { GQLContext } from "../../utils/context";
import authAPI from "../loaders/auth.api";

export const authResolvers = {
  Mutation: {
    registerUser: async (
      _: unknown,
      { input }: InputWrapper<RegisterUserInput>,
      context: GQLContext
    ): Promise<AuthResponse> => {
      return authAPI.registerUser(input, context);
    },

    loginUser: async (
      _: unknown,
      { input }: InputWrapper<LoginUserInput>,
      context: GQLContext
    ): Promise<AuthResponse> => {
      return authAPI.loginUser(input, context);
    },

    logoutUser: async (
      _: unknown,
      __: unknown,
      context: GQLContext
    ): Promise<BasicResponse> => {
      return authAPI.logoutUser(context);
    },
  },
};

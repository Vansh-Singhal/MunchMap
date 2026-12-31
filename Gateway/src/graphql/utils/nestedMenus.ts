import { GraphQLError } from "graphql";
import { nestedMenuLimit } from "../../utils/config";
import { RequestIdentity } from "../../utils/context";

const counts = new WeakMap<RequestIdentity, number>();

// A subscription keeps one context for its whole life, so each update starts a new count.
export const resetNestedMenus = (ctx: RequestIdentity): void => {
  counts.delete(ctx);
};

export const countNestedMenu = (ctx: RequestIdentity): void => {
  const count = (counts.get(ctx) ?? 0) + 1;
  counts.set(ctx, count);
  if (count > nestedMenuLimit) {
    throw new GraphQLError(`Request menus for at most ${nestedMenuLimit} outlets at a time`, {
      extensions: { code: "QUERY_TOO_LARGE" },
    });
  }
};

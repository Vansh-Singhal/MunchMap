import { GraphQLError } from "graphql";
import { NotificationEvent } from "../../types/event.types";
import { NotificationIdInput, NotificationListInput } from "../../types/notification.types";
import { InputWrapper } from "../../types/user.types";
import { GQLContext, RequestIdentity } from "../../utils/context";
import notificationAPI from "../loaders/notification.api";
import userAPI from "../loaders/user.api";
import { livePubSub, userTopic } from "../utils/livePubSub";

export const notificationResolvers = {
  Query: {
    myNotifications: (_: unknown, { input }: { input?: NotificationListInput }, ctx: GQLContext) =>
      notificationAPI.myNotifications(input, ctx),
  },
  Mutation: {
    markNotificationRead: (_: unknown, { input }: InputWrapper<NotificationIdInput>, ctx: GQLContext) =>
      notificationAPI.markRead(input.notificationId, ctx),
    markAllNotificationsRead: (_: unknown, __: unknown, ctx: GQLContext) => notificationAPI.markAllRead(ctx),
  },
  Subscription: {
    notificationReceived: {
      subscribe: async (_: unknown, __: unknown, ctx: RequestIdentity) => {
        const { user, message } = await userAPI.getMe(ctx);
        if (!user) throw new GraphQLError(message);
        return livePubSub.asyncIterableIterator<NotificationEvent>(userTopic(user._id));
      },
      resolve: ({ notificationId }: NotificationEvent, _: unknown, ctx: RequestIdentity) =>
        notificationAPI.getNotification(notificationId, ctx),
    },
  },
};

import { userResolvers } from "./user.resolver";
import { authResolvers } from "./auth.resolver";
import { adminResolvers } from "./admin.resolver";
import { vendorResolvers } from "./vendor.resolver";
import { menuResolvers } from "./menu.resolver";
import { orderResolvers } from "./order.resolver";
import { paymentResolvers } from "./payment.resolver";
import { notificationResolvers } from "./notification.resolver";

export default {
  UserResponse: userResolvers.UserResponse,
  Vendor: vendorResolvers.Vendor,
  MenuItem: menuResolvers.MenuItem,
  Order: orderResolvers.Order,

  Query: {
    ...userResolvers.Query,
    ...adminResolvers.Query,
    ...vendorResolvers.Query,
    ...menuResolvers.Query,
    ...orderResolvers.Query,
    ...paymentResolvers.Query,
    ...notificationResolvers.Query,
  },

  Mutation: {
    ...userResolvers.Mutation,
    ...authResolvers.Mutation,  // Add auth mutations if they exist
    ...adminResolvers.Mutation,
    ...vendorResolvers.Mutation,
    ...menuResolvers.Mutation,
    ...orderResolvers.Mutation,
    ...paymentResolvers.Mutation,
    ...notificationResolvers.Mutation,
  },

  Subscription: {
    ...orderResolvers.Subscription,
    ...vendorResolvers.Subscription,
    ...menuResolvers.Subscription,
    ...notificationResolvers.Subscription,
  },
};

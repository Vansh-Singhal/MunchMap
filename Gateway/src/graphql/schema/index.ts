import base from "./base.schema";
import user from "./user.schema";
import auth from "./auth.schema";
import admin from "./admin.schema";
import vendor from "./vendor.schema";
import menu from "./menu.schema";
import order from "./order.schema";
import payment from "./payment.schema";
import notification from "./notification.schema";

export const typeDefs = [base, user, auth, admin, vendor, menu, order, payment, notification];

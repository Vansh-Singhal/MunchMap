import { Response } from "express";
import { QueryFilter } from "mongoose";
import OrderDB, { Order, OrderStatus } from "../models/Order";
import { nextSequence } from "../models/Counter";
import { OrderAuthRequest } from "../types/authRequest";
import { CreateOrderBody, OrderListQuery, UpdateOrderStatusBody } from "../types/orderBody";
import { handleError, handleOrderError, isDuplicateKey } from "../utils/handleError";
import { fetchMenuItem } from "../utils/menuApi";
import { indiaDate } from "../utils/orderDate";
import { dispatchOrderEvents, orderEvent } from "../utils/orderEvents";
import { fetchOwnOutlet, fetchPublicOutlet } from "../utils/vendorApi";

const minimumPaise = 100;

// Outlets only see orders that were paid for, or that they handled before payments existed.
const visibleToOutlet = (vendor: string): QueryFilter<Order> => ({
  vendor, $or: [{ confirmedAt: { $exists: true } }, { status: { $in: ["accepted", "completed"] } }],
});

const basketOf = (vendor: string, items: { menuItemId: unknown; quantity: number }[]): string =>
  [vendor, ...items.map(({ menuItemId, quantity }) => `${menuItemId}:${quantity}`).sort()].join();

const findRepeatedOrder = async (
  user: string, { idempotencyKey, vendorId, items }: CreateOrderBody, res: Response
): Promise<Response | undefined> => {
  const order = await OrderDB.findOne({ user, idempotencyKey });
  if (!order) return undefined;
  if (basketOf(order.vendor.toString(), order.items) !== basketOf(vendorId, items)) {
    return handleError(res, "This checkout was already used for a different order", 409);
  }
  return res.status(200).json({ success: true, message: "Order already placed", order });
};

export const createOrder = async (
  req: OrderAuthRequest<Record<string, string>, CreateOrderBody>, res: Response
): Promise<Response> => {
  if (!req.userId) return handleError(res, "Authentication required", 401);
  try {
    const { idempotencyKey, vendorId, items } = req.body;
    const repeated = await findRepeatedOrder(req.userId, req.body, res);
    if (repeated) return repeated;
    const outlet = await fetchPublicOutlet(vendorId);
    if (!outlet.isActive) return handleError(res, "Outlet not found", 404);
    if (!outlet.isOpen) return handleError(res, "Outlet is closed", 409);

    const menuItems = await Promise.all(items.map(async ({ menuItemId, quantity }) =>
      ({ ...await fetchMenuItem(menuItemId), quantity })));
    if (menuItems.some((item) => item.vendor !== vendorId)) {
      return handleError(res, "All items must belong to the selected outlet", 400);
    }
    const unavailable = menuItems.filter((item) => !item.isAvailable);
    if (unavailable.length) {
      return handleError(res, `Currently unavailable: ${unavailable.map((item) => item.name).join(", ")}`, 409);
    }

    const orderItems = menuItems.map(({ _id, name, pricePaise, quantity }) =>
      ({ menuItemId: _id, name, pricePaise, quantity }));
    const totalPaise = orderItems.reduce((sum, item) => sum + item.pricePaise * item.quantity, 0);
    if (!Number.isSafeInteger(totalPaise)) return handleError(res, "Order total is too large", 400);
    if (totalPaise > 0 && totalPaise < minimumPaise) return handleError(res, "Order for at least ₹1", 400);
    const free = totalPaise === 0;

    const orderDate = indiaDate();
    const [orderNumber, dailyNumber] = await Promise.all([
      nextSequence("orders"), nextSequence(`outlet:${vendorId}:${orderDate}`),
    ]);
    const order = await OrderDB.create({
      idempotencyKey, orderNumber, dailyNumber, orderDate, user: req.userId, vendor: vendorId, outletName: outlet.outletName,
      items: orderItems, totalPaise,
      ...(free
        ? { status: "confirmed", confirmedAt: new Date(), pendingEvents: [orderEvent("pending"), orderEvent("confirmed")] }
        : { status: "pending", pendingEvents: [orderEvent("pending")] }),
    });
    void dispatchOrderEvents();
    return res.status(201).json({ success: true, message: "Order created successfully", order });
  } catch (error: unknown) {
    if (isDuplicateKey(error)) {
      try {
        const repeated = await findRepeatedOrder(req.userId, req.body, res);
        if (repeated) return repeated;
      } catch (lookupError: unknown) {
        return handleOrderError(res, lookupError);
      }
    }
    return handleOrderError(res, error);
  }
};

const visibleOrders = async (req: OrderAuthRequest<{ orderId: string }>): Promise<QueryFilter<Order>> => {
  if (req.role === "admin") return {};
  if (req.role === "vendor") return visibleToOutlet((await fetchOwnOutlet(req.cookies.token))._id);
  return { user: String(req.userId) };
};

export const getOrderById = async (
  req: OrderAuthRequest<{ orderId: string }>, res: Response
): Promise<Response> => {
  try {
    const order = await OrderDB.findOne({ _id: req.params.orderId, ...await visibleOrders(req) });
    if (!order) return handleError(res, "Order not found", 404);
    return res.status(200).json({ success: true, message: "Order retrieved successfully", order });
  } catch (error: unknown) {
    return handleOrderError(res, error);
  }
};

const listOrders = async (filter: QueryFilter<Order>, res: Response): Promise<Response> => {
  const { offset, limit }: OrderListQuery = res.locals.validatedQuery;
  const [orders, total] = await Promise.all([
    OrderDB.find(filter).sort({ _id: -1 }).skip(offset).limit(limit), OrderDB.countDocuments(filter),
  ]);
  return res.status(200).json({ success: true, message: "Orders retrieved successfully",
    orders, total, offset, limit, count: orders.length });
};

export const getMyOrders = async (req: OrderAuthRequest, res: Response): Promise<Response> => {
  if (!req.userId) return handleError(res, "Authentication required", 401);
  try {
    return await listOrders({ user: req.userId }, res);
  } catch (error: unknown) {
    return handleOrderError(res, error);
  }
};

export const getOutletOrders = async (req: OrderAuthRequest, res: Response): Promise<Response> => {
  try {
    const outlet = await fetchOwnOutlet(req.cookies.token);
    return await listOrders(visibleToOutlet(outlet._id), res);
  } catch (error: unknown) {
    return handleOrderError(res, error);
  }
};

const vendorTransitions: Record<UpdateOrderStatusBody["status"], OrderStatus[]> = {
  accepted: ["confirmed"],
  completed: ["accepted"],
  cancelled: ["confirmed", "accepted"],
};

const changeStatus = async (
  owned: QueryFilter<Order>, actor: "student" | "vendor", from: OrderStatus[], to: OrderStatus, res: Response
): Promise<Response> => {
  const order = await OrderDB.findOneAndUpdate(
    { ...owned, status: { $in: from } },
    { $set: { status: to }, $push: { pendingEvents: orderEvent(to, to === "cancelled" ? actor : undefined) } },
    { returnDocument: "after", runValidators: true }
  );
  if (order) {
    void dispatchOrderEvents();
    return res.status(200).json({ success: true, message: `Order ${to}`, order });
  }
  const current = await OrderDB.findOne(owned).select("status");
  if (!current) return handleError(res, "Order not found", 404);
  return handleError(res, `Cannot change status from ${current.status} to ${to}`, 409);
};

export const updateOrderStatus = async (
  req: OrderAuthRequest<{ orderId: string }, UpdateOrderStatusBody>, res: Response
): Promise<Response> => {
  try {
    const outlet = await fetchOwnOutlet(req.cookies.token);
    const { status } = req.body;
    return await changeStatus(
      { _id: req.params.orderId, ...visibleToOutlet(outlet._id) }, "vendor", vendorTransitions[status], status, res
    );
  } catch (error: unknown) {
    return handleOrderError(res, error);
  }
};

export const cancelMyOrder = async (
  req: OrderAuthRequest<{ orderId: string }>, res: Response
): Promise<Response> => {
  if (!req.userId) return handleError(res, "Authentication required", 401);
  try {
    return await changeStatus(
      { _id: req.params.orderId, user: req.userId }, "student", ["pending", "confirmed"], "cancelled", res
    );
  } catch (error: unknown) {
    return handleOrderError(res, error);
  }
};

export const getAllOrders = async (_: OrderAuthRequest, res: Response): Promise<Response> => {
  try {
    return await listOrders({}, res);
  } catch (error: unknown) {
    return handleOrderError(res, error);
  }
};

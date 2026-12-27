import { Response } from "express";
import OrderDB, { Order } from "../models/Order";
import { nextSequence } from "../models/Counter";
import { OrderAuthRequest } from "../types/authRequest";
import { CreateOrderBody, OrderListQuery } from "../types/orderBody";
import { handleError, handleOrderError } from "../utils/handleError";
import { fetchMenuItem } from "../utils/menuApi";
import { indiaDate } from "../utils/orderDate";
import { fetchPublicOutlet } from "../utils/vendorApi";


export const createOrder = async (
  req: OrderAuthRequest<Record<string, string>, CreateOrderBody>, res: Response
): Promise<Response> => {
  try {
    const { vendorId, items } = req.body;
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

    const orderDate = indiaDate();
    const [orderNumber, dailyNumber] = await Promise.all([
      nextSequence("orders"), nextSequence(`outlet:${vendorId}:${orderDate}`),
    ]);
    const order = await OrderDB.create({
      orderNumber, dailyNumber, orderDate, user: req.userId, vendor: vendorId,
      items: orderItems, totalPaise, status: "pending",
    });
    return res.status(201).json({ success: true, message: "Order created successfully", order });
  } catch (error: unknown) {
    return handleOrderError(res, error);
  }
};

// Get order by ID
export const getOrderById = async (
  req: OrderAuthRequest<{ orderId: string }>,
  res: Response
): Promise<Response> => {
  try {
    const { orderId } = req.params;

    const order: Order | null = await OrderDB.findById(orderId);

    if (!order) {
      return res
        .status(404)
        .json({ success: false, message: "Order not found" });
    }

    return res.status(200).json({
      success: true,
      message: "Order retrieved successfully",
      order,
    });
  } catch (err: unknown) {
    return handleOrderError(res, err);
  }
};

const listOrders = async (filter: { user?: string; vendor?: string }, res: Response): Promise<Response> => {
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

// Get all orders for a specific vendor
export const getOrdersByVendor = async (
  req: OrderAuthRequest<{ vendorId: string }>,
  res: Response
): Promise<Response> => {
  try {
    const { vendorId } = req.params;
    const orders: Order[] = await OrderDB.find({ vendor: vendorId }).sort({
      createdAt: -1,
    });

    return res.status(200).json({
      success: true,
      message: "Vendor orders retrieved successfully",
      orders,
    });
  } catch (err: unknown) {
    return handleOrderError(res, err);
  }
};

// Update order status
export const updateOrderStatus = async (
  req: OrderAuthRequest<{ orderId: string }, { status: Order["status"] }>,
  res: Response
): Promise<Response> => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;

    const validStatuses: Order["status"][] = [
      "accepted",
      "completed",
      "cancelled",
      "confirmed",
    ];
    if (!validStatuses.includes(status)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid status value" });
    }

    const order = await OrderDB.findById(orderId);
    if (!order)
      return res
        .status(404)
        .json({ success: false, message: "Order not found" });

    // Allowed transitions
    const allowedTransitions: Record<string, string[]> = {
      confirmed: ["accepted", "cancelled"],
      accepted: ["completed", "cancelled"],
    };

    if (!allowedTransitions[order.status]?.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot change status from ${order.status} to ${status}`,
      });
    }

    order.status = status;
    await order.save();

    return res.status(200).json({
      success: true,
      message: `Order status updated to ${status}`,
      order,
    });
  } catch (err: unknown) {
    return handleOrderError(res, err);
  }
};

// Get all orders (admin/debug route)
export const getAllOrders = async (
  _: OrderAuthRequest,
  res: Response
): Promise<Response> => {
  try {
    const orders: Order[] = await OrderDB.find().sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      message: "All orders retrieved successfully",
      orders,
    });
  } catch (err: unknown) {
    return handleOrderError(res, err);
  }
};

export const updateToConfirmed = async (
  req: OrderAuthRequest<{ orderId: string }>,
  res: Response
): Promise<Response> => {
  try {
    const { orderId } = req.params;

    const order = await OrderDB.findById(orderId);
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    if (order.status !== "pending") {
      return res.status(400).json({ success: false, message: "Payment already confirmed or order processed" });
    }

    order.status = "confirmed";
    await order.save();

    return res.status(200).json({ success: true, message: "Status updated to confirmed", order });
  } catch (err: unknown) {
    return handleOrderError(res, err);
  }
};

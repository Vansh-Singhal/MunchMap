import { Router } from "express";
import {
  createOrder,
  getOrderById,
  getOrdersByUser,
  getOrdersByVendor,
  updateOrderStatus,
  updateToConfirmed
} from "../controllers/orderController";
import { protect, requireRole } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { createOrderSchema } from "../types/orderBody";

const router: Router = Router();
router.use(protect);

// Create a new order
// POST /order/
router.post("/", requireRole("student"), validateRequest(createOrderSchema), createOrder);

// Get order by ID
// GET /order/orderid
router.get("/:orderId", getOrderById);

// Get all orders for a specific user
// GET /order/user/userid
router.get("/user/:userId", getOrdersByUser);

// Get all orders for a specific vendor
// GET /order/vendor/vendorid
router.get("/vendor/:vendorId",requireRole("vendor"), getOrdersByVendor);

// Update order status (confirmed, accepted, completed, cancelled)
// PATCH /order/status/orderid
router.patch("/status/:orderId/",requireRole("vendor") , updateOrderStatus);

// Update order status from pending to confirmed
// PATCH /order/confirm/orderid
router.patch("/confirm/:orderId/", updateToConfirmed);

export default router;

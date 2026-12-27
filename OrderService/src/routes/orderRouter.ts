import { Router } from "express";
import {
  createOrder,
  getAllOrders,
  getOrderById,
  getMyOrders,
  getOutletOrders,
  updateOrderStatus,
  updateToConfirmed
} from "../controllers/orderController";
import { protect, requireRole } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { createOrderSchema, orderIdSchema, orderListSchema } from "../types/orderBody";

const router: Router = Router();
router.use(protect);

router.post("/", requireRole("student"), validateRequest(createOrderSchema), createOrder);

router.get("/", requireRole("admin"), validateRequest(orderListSchema, "query"), getAllOrders);
router.get("/me", requireRole("student"), validateRequest(orderListSchema, "query"), getMyOrders);
router.get("/outlet", requireRole("vendor"), validateRequest(orderListSchema, "query"), getOutletOrders);
router.get("/:orderId", validateRequest(orderIdSchema, "params"), getOrderById);

// Update order status (confirmed, accepted, completed, cancelled)
// PATCH /order/status/orderid
router.patch("/status/:orderId/",requireRole("vendor") , updateOrderStatus);

// Update order status from pending to confirmed
// PATCH /order/confirm/orderid
router.patch("/confirm/:orderId/", updateToConfirmed);

export default router;

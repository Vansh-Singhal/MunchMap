import { Router } from "express";
import {
  cancelMyOrder,
  createOrder,
  getAllOrders,
  getOrderById,
  getMyOrders,
  getOutletOrders,
  updateOrderStatus,
} from "../controllers/orderController";
import { protect, requireRole } from "../middlewares/authMiddleware";
import { limitOrders } from "../middlewares/orderLimit";
import { validateRequest } from "../middlewares/validateRequest";
import { createOrderSchema, orderIdSchema, orderListSchema, orderStatusSchema } from "../types/orderBody";

const router: Router = Router();
router.use(protect);

router.post("/", requireRole("student"), validateRequest(createOrderSchema), limitOrders, createOrder);

router.get("/", requireRole("admin"), validateRequest(orderListSchema, "query"), getAllOrders);
router.get("/me", requireRole("student"), validateRequest(orderListSchema, "query"), getMyOrders);
router.get("/outlet", requireRole("vendor"), validateRequest(orderListSchema, "query"), getOutletOrders);
router.get("/:orderId", validateRequest(orderIdSchema, "params"), getOrderById);

router.patch("/:orderId/status", requireRole("vendor"), validateRequest(orderIdSchema, "params"), validateRequest(orderStatusSchema), updateOrderStatus);
router.patch("/:orderId/cancel", requireRole("student"), validateRequest(orderIdSchema, "params"), cancelMyOrder);

export default router;

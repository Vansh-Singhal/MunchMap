import { Router } from "express";
import { getAllPayments, getPaymentForOrder, payInSandbox, startPayment } from "../controllers/paymentController";
import { protect, requireRole } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { orderIdSchema, paymentListSchema, startPaymentSchema } from "../types/paymentBody";

const router: Router = Router();
router.use(protect);

router.post("/", requireRole("student"), validateRequest(startPaymentSchema), startPayment);
router.post("/sandbox", requireRole("student"), validateRequest(startPaymentSchema), payInSandbox);
router.get("/", requireRole("admin"), validateRequest(paymentListSchema, "query"), getAllPayments);
router.get("/order/:orderId", validateRequest(orderIdSchema, "params"), getPaymentForOrder);

export default router;

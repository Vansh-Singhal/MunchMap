import { raw, Router } from "express";
import { receiveWebhook } from "../controllers/webhookController";

const router: Router = Router();

// The signature covers the exact bytes, so this body must not be parsed first.
router.post("/razorpay", raw({ type: () => true, limit: "256kb" }), receiveWebhook);

export default router;

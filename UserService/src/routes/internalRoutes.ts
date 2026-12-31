import { Router } from "express";
import { getRecipient } from "../controllers/internalController";
import { requireServiceKey } from "../middleware/serviceKey";
import { validateRequest } from "../middleware/validateRequest";
import { userIdSchema } from "../types/userBody";

const router: Router = Router();
router.use(requireServiceKey);

router.get("/users/:id", validateRequest(userIdSchema, "params"), getRecipient);

export default router;

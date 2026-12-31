import { Router } from "express";
import {
  getMyNotifications,
  getNotificationById,
  markAllNotificationsRead,
  markNotificationRead,
} from "../controllers/notificationController";
import { protect } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { notificationIdSchema, notificationListSchema } from "../types/notificationQuery";

const router: Router = Router();
router.use(protect);

router.get("/", validateRequest(notificationListSchema, "query"), getMyNotifications);
router.patch("/read", markAllNotificationsRead);
router.get("/:notificationId", validateRequest(notificationIdSchema, "params"), getNotificationById);
router.patch("/:notificationId/read", validateRequest(notificationIdSchema, "params"), markNotificationRead);

export default router;

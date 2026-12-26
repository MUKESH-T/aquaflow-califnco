import { Router } from "express";
import { verifyFirebaseToken } from "../middleware/authMiddleware";
import {
  getDealerStatus,
  getMyProfile,
  submitDealerApplication,
  updateMyProfile,
} from "../controllers/userController";

const router = Router();

router.get("/users/me", verifyFirebaseToken, getMyProfile);
router.put("/users/me", verifyFirebaseToken, updateMyProfile);
router.post("/dealers/apply", verifyFirebaseToken, submitDealerApplication);
router.get("/dealers/status", verifyFirebaseToken, getDealerStatus);

export default router;

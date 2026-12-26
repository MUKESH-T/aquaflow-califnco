import { Router } from "express";
import { verifyFirebaseToken } from "../middleware/authMiddleware";
import {
  createPaymentOrder,
  getMyOrderById,
  listMyOrders,
  reportPaymentFailure,
  verifyPayment,
} from "../controllers/orderController";

const router = Router();

router.use(verifyFirebaseToken);

// Create a Razorpay payment order (keep both routes for backwards compatibility)
router.post("/create-payment-order", createPaymentOrder);
router.post("/create-payment", createPaymentOrder);

// Verify Razorpay payment signature & finalize order atomically
router.post("/verify-payment", verifyPayment);

// Record cancelled or failed payment attempt
router.post("/payment-failed", reportPaymentFailure);

// Customer / Dealer order history
router.get("/", listMyOrders);
router.get("/:orderId", getMyOrderById);

export default router;

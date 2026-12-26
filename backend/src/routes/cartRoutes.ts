import { Router } from "express";
import { verifyFirebaseToken } from "../middleware/authMiddleware";
import {
  addCartItem,
  clearCartHandler,
  getCart,
  removeCartItem,
  updateCartItem,
} from "../controllers/cartController";

const router = Router();

router.use(verifyFirebaseToken);

router.get("/", getCart);
router.post("/items", addCartItem);
router.patch("/items/:productId", updateCartItem);
router.delete("/items/:productId", removeCartItem);
router.delete("/", clearCartHandler);

export default router;

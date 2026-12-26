import { Router } from "express";
import { requireAdmin, verifyFirebaseToken } from "../middleware/authMiddleware";
import {
  adminCreateCategory,
  adminCreateProduct,
  adminListCategories,
  adminListDealers,
  adminListOrders,
  adminListProducts,
  adminListUsers,
  adminToggleProductStatus,
  adminUpdateCategory,
  adminUpdateDealerStatus,
  adminUpdateOrderStatus,
  adminUpdateProduct,
  adminUploadProductImage,
  getDashboardStats,
} from "../controllers/adminController";

const router = Router();

// Every admin route requires a valid Firebase ID token AND admin: true custom claim.
router.use(verifyFirebaseToken, requireAdmin);

router.get("/stats", getDashboardStats);

router.get("/products", adminListProducts);
router.post("/products", adminCreateProduct);
router.patch("/products/:productId", adminUpdateProduct);
router.patch("/products/:productId/status", adminToggleProductStatus);
router.post("/products/:productId/image", adminUploadProductImage);

router.get("/categories", adminListCategories);
router.post("/categories", adminCreateCategory);
router.patch("/categories/:categoryId", adminUpdateCategory);

router.get("/users", adminListUsers);

router.get("/dealers", adminListDealers);
router.patch("/dealers/:userId/status", adminUpdateDealerStatus);

router.get("/orders", adminListOrders);
router.patch("/orders/:orderId/status", adminUpdateOrderStatus);

export default router;

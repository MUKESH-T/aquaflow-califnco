import { Router } from "express";
import { optionalVerifyFirebaseToken } from "../middleware/authMiddleware";
import { getProductById, listCategories, listProducts } from "../controllers/catalogController";

const router = Router();

router.get("/products", optionalVerifyFirebaseToken, listProducts);
router.get("/products/:productId", optionalVerifyFirebaseToken, getProductById);
router.get("/categories", listCategories);

export default router;

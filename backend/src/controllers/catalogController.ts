import { Response } from "express";
import { adminDb } from "../config/firebase";
import { AuthRequest, canSeeWholesalePrice } from "../middleware/authMiddleware";
import { sendError, sendSuccess, serializeTimestamp } from "../utils/apiResponse";

function mapProduct(
  docId: string,
  data: FirebaseFirestore.DocumentData,
  includeWholesale: boolean
) {
  const base: Record<string, unknown> = {
    id: docId,
    name: data.name ?? "",
    sku: data.sku ?? "",
    categoryId: data.categoryId ?? "",
    description: data.description ?? "",
    retailPrice: Number(data.retailPrice ?? 0),
    stock: Number(data.stock ?? 0),
    imageUrl: data.imageUrl ?? "",
    imagePublicId: data.imagePublicId ?? null,
    active: data.active === true,
    createdAt: serializeTimestamp(data.createdAt),
    updatedAt: serializeTimestamp(data.updatedAt),
  };

  if (includeWholesale) {
    base.wholesalePrice = Number(data.wholesalePrice ?? 0);
  }

  return base;
}

export async function listProducts(req: AuthRequest, res: Response) {
  try {
    const includeWholesale = canSeeWholesalePrice(req.user);
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId.trim().toLowerCase() : "";
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const inStockOnly = req.query.inStock === "true";

    const snapshot = await adminDb
      .collection("products")
      .where("active", "==", true)
      .get();

    let products = snapshot.docs.map((doc) =>
      mapProduct(doc.id, doc.data(), includeWholesale)
    );

    if (categoryId && categoryId !== "all") {
      products = products.filter(
        (p) => String(p.categoryId).toLowerCase() === categoryId
      );
    }

    if (search) {
      products = products.filter(
        (p) =>
          String(p.name).toLowerCase().includes(search) ||
          String(p.sku).toLowerCase().includes(search) ||
          String(p.categoryId).toLowerCase().includes(search) ||
          String(p.description).toLowerCase().includes(search)
      );
    }

    if (inStockOnly) {
      products = products.filter((p) => Number(p.stock) > 0);
    }

    products.sort((a, b) => String(a.name).localeCompare(String(b.name)));

    return sendSuccess(res, {
      products,
      total: products.length,
      pricingTier: includeWholesale ? "wholesale" : "retail",
    });
  } catch (error) {
    console.error("List products error:", error);
    return sendError(res, "Unable to load products", 500);
  }
}

export async function getProductById(req: AuthRequest, res: Response) {
  try {
    const productId = String(req.params.productId || "").trim();
    if (!productId) {
      return sendError(res, "Product ID is required", 400);
    }

    const docSnap = await adminDb.collection("products").doc(productId).get();
    if (!docSnap.exists) {
      return sendError(res, "Product not found", 404);
    }

    const data = docSnap.data()!;
    if (data.active !== true && !req.user?.isAdmin) {
      return sendError(res, "Product is unavailable", 404);
    }

    const includeWholesale = canSeeWholesalePrice(req.user);

    return sendSuccess(res, {
      product: mapProduct(docSnap.id, data, includeWholesale),
      pricingTier: includeWholesale ? "wholesale" : "retail",
    });
  } catch (error) {
    console.error("Get product error:", error);
    return sendError(res, "Unable to load product", 500);
  }
}

export async function listCategories(_req: AuthRequest, res: Response) {
  try {
    const [categoriesSnap, productsSnap] = await Promise.all([
      adminDb.collection("categories").get(),
      adminDb.collection("products").where("active", "==", true).get(),
    ]);

    const counts: Record<string, number> = {};
    productsSnap.forEach((doc) => {
      const cat = String(doc.data().categoryId || "").toLowerCase();
      counts[cat] = (counts[cat] || 0) + 1;
    });

    const categories = categoriesSnap.docs
      .map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          name: data.name ?? doc.id,
          description: data.description ?? "",
          active: data.active !== false,
          productCount: counts[doc.id.toLowerCase()] || 0,
        };
      })
      .filter((c) => c.active)
      .sort((a, b) => a.name.localeCompare(b.name));

    return sendSuccess(res, { categories, total: categories.length });
  } catch (error) {
    console.error("List categories error:", error);
    return sendError(res, "Unable to load categories", 500);
  }
}

import { Response } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../config/firebase";
import { AuthRequest, canSeeWholesalePrice } from "../middleware/authMiddleware";
import { sendError, sendSuccess } from "../utils/apiResponse";
import { isValidQuantity } from "../utils/validation";

async function buildCartResponse(uid: string, includeWholesale: boolean) {
  const cartSnap = await adminDb
    .collection("carts")
    .doc(uid)
    .collection("items")
    .get();

  if (cartSnap.empty) {
    return {
      items: [],
      itemCount: 0,
      subtotal: 0,
      pricingTier: includeWholesale ? "wholesale" : "retail",
    };
  }

  const items: Array<Record<string, unknown>> = [];
  let subtotal = 0;
  let itemCount = 0;

  for (const cartDoc of cartSnap.docs) {
    const cartData = cartDoc.data();
    const quantity = Number(cartData.quantity ?? 0);
    const productSnap = await adminDb.collection("products").doc(cartDoc.id).get();
    if (!productSnap.exists) continue;
    const product = productSnap.data()!;
    if (product.active !== true) continue;

    const unitPrice = includeWholesale
      ? Number(product.wholesalePrice ?? 0)
      : Number(product.retailPrice ?? 0);
    const lineTotal = unitPrice * quantity;
    subtotal += lineTotal;
    itemCount += quantity;

    const item: Record<string, unknown> = {
      id: cartDoc.id,
      productId: cartDoc.id,
      name: product.name ?? "",
      sku: product.sku ?? "",
      categoryId: product.categoryId ?? "",
      imageUrl: product.imageUrl ?? "",
      stock: Number(product.stock ?? 0),
      quantity,
      retailPrice: Number(product.retailPrice ?? 0),
      unitPrice,
      lineTotal,
    };

    if (includeWholesale) {
      item.wholesalePrice = Number(product.wholesalePrice ?? 0);
    }

    items.push(item);
  }

  return {
    items,
    itemCount,
    subtotal,
    pricingTier: includeWholesale ? "wholesale" : "retail",
  };
}

export async function getCart(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) return sendError(res, "Authentication required", 401);

    const includeWholesale = canSeeWholesalePrice(req.user);
    const cart = await buildCartResponse(uid, includeWholesale);
    return sendSuccess(res, cart);
  } catch (error) {
    console.error("Get cart error:", error);
    return sendError(res, "Unable to load cart", 500);
  }
}

export async function addCartItem(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) return sendError(res, "Authentication required", 401);

    const { productId, quantity = 1 } = req.body ?? {};
    if (typeof productId !== "string" || !productId.trim()) {
      return sendError(res, "Product ID is required", 400);
    }
    if (!isValidQuantity(quantity, 100)) {
      return sendError(res, "Quantity must be an integer between 1 and 100", 400);
    }

    const cleanProductId = productId.trim();
    const productRef = adminDb.collection("products").doc(cleanProductId);
    const itemRef = adminDb.collection("carts").doc(uid).collection("items").doc(cleanProductId);

    await adminDb.runTransaction(async (tx) => {
      const productSnap = await tx.get(productRef);
      if (!productSnap.exists) {
        throw new Error("PRODUCT_NOT_FOUND");
      }
      const product = productSnap.data()!;
      if (product.active !== true) {
        throw new Error("PRODUCT_UNAVAILABLE");
      }
      const stock = Number(product.stock ?? 0);
      if (stock <= 0) {
        throw new Error("OUT_OF_STOCK");
      }

      const existingSnap = await tx.get(itemRef);
      const existingQty = existingSnap.exists ? Number(existingSnap.data()?.quantity ?? 0) : 0;
      const newQty = existingQty + quantity;
      if (newQty > stock) {
        throw new Error(`INSUFFICIENT_STOCK:${stock}`);
      }
      if (newQty > 100) {
        throw new Error("MAX_QUANTITY");
      }

      tx.set(itemRef, {
        productId: cleanProductId,
        quantity: newQty,
        addedAt: existingSnap.exists ? existingSnap.data()?.addedAt : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const cart = await buildCartResponse(uid, canSeeWholesalePrice(req.user));
    return sendSuccess(res, cart, "Added to cart", 201);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "PRODUCT_NOT_FOUND") return sendError(res, "Product not found", 404);
    if (msg === "PRODUCT_UNAVAILABLE") return sendError(res, "Product is unavailable", 400);
    if (msg === "OUT_OF_STOCK") return sendError(res, "Product is out of stock", 400);
    if (msg === "MAX_QUANTITY") return sendError(res, "Maximum 100 units per item allowed", 400);
    if (msg.startsWith("INSUFFICIENT_STOCK:")) {
      return sendError(res, `Only ${msg.split(":")[1]} units are available`, 400);
    }
    console.error("Add cart item error:", error);
    return sendError(res, "Unable to update cart", 500);
  }
}

export async function updateCartItem(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) return sendError(res, "Authentication required", 401);

    const productId = String(req.params.productId || "").trim();
    const { quantity } = req.body ?? {};
    if (!productId) return sendError(res, "Product ID is required", 400);
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 0 || quantity > 100) {
      return sendError(res, "Quantity must be an integer between 0 and 100", 400);
    }

    const itemRef = adminDb.collection("carts").doc(uid).collection("items").doc(productId);
    if (quantity === 0) {
      await itemRef.delete();
      const cart = await buildCartResponse(uid, canSeeWholesalePrice(req.user));
      return sendSuccess(res, cart, "Item removed from cart");
    }

    const productRef = adminDb.collection("products").doc(productId);
    await adminDb.runTransaction(async (tx) => {
      const productSnap = await tx.get(productRef);
      if (!productSnap.exists) throw new Error("PRODUCT_NOT_FOUND");
      const product = productSnap.data()!;
      if (product.active !== true) throw new Error("PRODUCT_UNAVAILABLE");
      const stock = Number(product.stock ?? 0);
      if (quantity > stock) throw new Error(`INSUFFICIENT_STOCK:${stock}`);

      const itemSnap = await tx.get(itemRef);
      if (!itemSnap.exists) throw new Error("ITEM_NOT_FOUND");
      tx.update(itemRef, {
        quantity,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const cart = await buildCartResponse(uid, canSeeWholesalePrice(req.user));
    return sendSuccess(res, cart, "Cart updated");
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "PRODUCT_NOT_FOUND" || msg === "ITEM_NOT_FOUND") {
      return sendError(res, "Cart item not found", 404);
    }
    if (msg === "PRODUCT_UNAVAILABLE") return sendError(res, "Product is unavailable", 400);
    if (msg.startsWith("INSUFFICIENT_STOCK:")) {
      return sendError(res, `Only ${msg.split(":")[1]} units are available`, 400);
    }
    console.error("Update cart item error:", error);
    return sendError(res, "Unable to update cart item", 500);
  }
}

export async function removeCartItem(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) return sendError(res, "Authentication required", 401);

    const productId = String(req.params.productId || "").trim();
    if (!productId) return sendError(res, "Product ID is required", 400);

    await adminDb.collection("carts").doc(uid).collection("items").doc(productId).delete();
    const cart = await buildCartResponse(uid, canSeeWholesalePrice(req.user));
    return sendSuccess(res, cart, "Item removed from cart");
  } catch (error) {
    console.error("Remove cart item error:", error);
    return sendError(res, "Unable to remove item from cart", 500);
  }
}

export async function clearCartHandler(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) return sendError(res, "Authentication required", 401);

    const snap = await adminDb.collection("carts").doc(uid).collection("items").get();
    const batch = adminDb.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    return sendSuccess(
      res,
      { items: [], itemCount: 0, subtotal: 0, pricingTier: canSeeWholesalePrice(req.user) ? "wholesale" : "retail" },
      "Cart cleared"
    );
  } catch (error) {
    console.error("Clear cart error:", error);
    return sendError(res, "Unable to clear cart", 500);
  }
}

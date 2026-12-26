import { Response } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../config/firebase";
import cloudinary from "../config/cloudinary";
import { AuthRequest } from "../middleware/authMiddleware";
import { sendError, sendSuccess, serializeTimestamp } from "../utils/apiResponse";
import {
  isNonEmptyString,
  isNonNegativeInteger,
  isPositiveNumber,
  ORDER_STATUS_TRANSITIONS,
  sanitizeImageDataUri,
  slugifyId,
} from "../utils/validation";

export async function getDashboardStats(_req: AuthRequest, res: Response) {
  try {
    const [productsSnap, categoriesSnap, usersSnap, ordersSnap, appsSnap] =
      await Promise.all([
        adminDb.collection("products").get(),
        adminDb.collection("categories").get(),
        adminDb.collection("users").get(),
        adminDb.collection("orders").get(),
        adminDb.collection("dealerApplications").get(),
      ]);

    let activeProducts = 0;
    let lowStockProducts = 0;
    let outOfStockProducts = 0;
    productsSnap.forEach((doc) => {
      const p = doc.data();
      if (p.active === true) activeProducts++;
      const stock = Number(p.stock ?? 0);
      if (stock <= 0) outOfStockProducts++;
      else if (stock <= 10) lowStockProducts++;
    });

    let customers = 0;
    let approvedDealers = 0;
    let pendingDealers = 0;
    usersSnap.forEach((doc) => {
      const u = doc.data();
      if (u.role === "dealer") {
        if (u.dealerStatus === "approved") approvedDealers++;
        else if (u.dealerStatus === "pending") pendingDealers++;
      } else {
        customers++;
      }
    });

    let paidOrders = 0;
    let totalRevenue = 0;
    let pendingOrders = 0;
    const recentOrders: Array<Record<string, unknown>> = [];

    ordersSnap.forEach((doc) => {
      const o = doc.data();
      if (o.paymentStatus === "paid") {
        paidOrders++;
        totalRevenue += Number(o.totalAmount ?? 0);
      }
      if (o.orderStatus === "confirmed" || o.orderStatus === "processing") {
        pendingOrders++;
      }
      recentOrders.push({
        orderId: o.orderId || doc.id,
        customerName: o.customerName ?? "",
        customerType: o.customerType ?? "customer",
        totalAmount: Number(o.totalAmount ?? 0),
        paymentStatus: o.paymentStatus ?? "pending",
        orderStatus: o.orderStatus ?? "payment_pending",
        createdAt: serializeTimestamp(o.createdAt),
      });
    });

    recentOrders.sort((a, b) => {
      const ta = a.createdAt ? new Date(String(a.createdAt)).getTime() : 0;
      const tb = b.createdAt ? new Date(String(b.createdAt)).getTime() : 0;
      return tb - ta;
    });

    let pendingApplications = 0;
    appsSnap.forEach((doc) => {
      if (doc.data().status === "pending") pendingApplications++;
    });

    return sendSuccess(res, {
      products: {
        total: productsSnap.size,
        active: activeProducts,
        lowStock: lowStockProducts,
        outOfStock: outOfStockProducts,
      },
      categories: {
        total: categoriesSnap.size,
      },
      users: {
        total: usersSnap.size,
        customers,
        approvedDealers,
        pendingDealers,
      },
      dealerApplications: {
        total: appsSnap.size,
        pending: pendingApplications,
      },
      orders: {
        total: ordersSnap.size,
        paid: paidOrders,
        pendingFulfillment: pendingOrders,
        totalRevenue: Math.round(totalRevenue * 100) / 100,
      },
      recentOrders: recentOrders.slice(0, 6),
    });
  } catch (error) {
    console.error("Dashboard stats error:", error);
    return sendError(res, "Unable to load dashboard statistics", 500);
  }
}

export async function adminListProducts(_req: AuthRequest, res: Response) {
  try {
    const snapshot = await adminDb.collection("products").get();
    const products = snapshot.docs
      .map((doc) => {
        const d = doc.data();
        return {
          id: doc.id,
          name: d.name ?? "",
          sku: d.sku ?? "",
          categoryId: d.categoryId ?? "",
          description: d.description ?? "",
          retailPrice: Number(d.retailPrice ?? 0),
          wholesalePrice: Number(d.wholesalePrice ?? 0),
          stock: Number(d.stock ?? 0),
          imageUrl: d.imageUrl ?? "",
          imagePublicId: d.imagePublicId ?? null,
          active: d.active === true,
          createdAt: serializeTimestamp(d.createdAt),
          updatedAt: serializeTimestamp(d.updatedAt),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return sendSuccess(res, { products, total: products.length });
  } catch (error) {
    console.error("Admin list products error:", error);
    return sendError(res, "Unable to load products", 500);
  }
}

export async function adminCreateProduct(req: AuthRequest, res: Response) {
  try {
    const {
      name,
      sku,
      categoryId,
      description,
      retailPrice,
      wholesalePrice,
      stock,
      active = true,
      imageDataUri,
    } = req.body ?? {};

    if (!isNonEmptyString(name, 2, 120)) {
      return sendError(res, "Product name is required (2-120 chars)", 400);
    }
    if (!isNonEmptyString(sku, 2, 50)) {
      return sendError(res, "SKU is required", 400);
    }
    if (!isNonEmptyString(categoryId, 2, 60)) {
      return sendError(res, "Category ID is required", 400);
    }
    if (!isPositiveNumber(retailPrice)) {
      return sendError(res, "Retail price must be a positive number", 400);
    }
    if (!isPositiveNumber(wholesalePrice)) {
      return sendError(res, "Wholesale price must be a positive number", 400);
    }
    if (!isNonNegativeInteger(stock)) {
      return sendError(res, "Stock must be a non-negative integer", 400);
    }

    const catSnap = await adminDb.collection("categories").doc(categoryId.trim()).get();
    if (!catSnap.exists) {
      return sendError(res, "Selected category does not exist", 400);
    }

    const skuClean = sku.trim().toUpperCase();
    const existingSku = await adminDb
      .collection("products")
      .where("sku", "==", skuClean)
      .limit(1)
      .get();
    if (!existingSku.empty) {
      return sendError(res, `SKU ${skuClean} already exists`, 409);
    }

    const docId = slugifyId(`${categoryId}-${skuClean}`) || adminDb.collection("products").doc().id;
    const productRef = adminDb.collection("products").doc(docId);

    let imageUrl = "";
    let imagePublicId: string | null = null;

    if (imageDataUri) {
      const sanitized = sanitizeImageDataUri(imageDataUri);
      if (!sanitized) {
        return sendError(res, "Invalid image format or size (JPEG/PNG/WebP, max 5 MB)", 400);
      }
      const uploadResult = await cloudinary.uploader.upload(sanitized, {
        folder: "aquaflow/products",
        public_id: docId,
        overwrite: true,
        resource_type: "image",
      });
      imageUrl = uploadResult.secure_url;
      imagePublicId = uploadResult.public_id;
    }

    const productData = {
      name: name.trim(),
      sku: skuClean,
      categoryId: categoryId.trim(),
      description: typeof description === "string" ? description.trim().slice(0, 1000) : "",
      retailPrice: Math.round(retailPrice * 100) / 100,
      wholesalePrice: Math.round(wholesalePrice * 100) / 100,
      stock,
      imageUrl,
      imagePublicId,
      active: Boolean(active),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await productRef.set(productData);
    return sendSuccess(
      res,
      { product: { id: docId, ...productData } },
      "Product created successfully",
      201
    );
  } catch (error) {
    console.error("Create product error:", error);
    return sendError(res, "Unable to create product", 500);
  }
}

export async function adminUpdateProduct(req: AuthRequest, res: Response) {
  try {
    const productId = String(req.params.productId || "").trim();
    if (!productId) return sendError(res, "Product ID is required", 400);

    const productRef = adminDb.collection("products").doc(productId);
    const productSnap = await productRef.get();
    if (!productSnap.exists) return sendError(res, "Product not found", 404);

    const {
      name,
      sku,
      categoryId,
      description,
      retailPrice,
      wholesalePrice,
      stock,
      active,
    } = req.body ?? {};

    const updates: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (name !== undefined) {
      if (!isNonEmptyString(name, 2, 120)) return sendError(res, "Invalid product name", 400);
      updates.name = name.trim();
    }
    if (sku !== undefined) {
      if (!isNonEmptyString(sku, 2, 50)) return sendError(res, "Invalid SKU", 400);
      updates.sku = sku.trim().toUpperCase();
    }
    if (categoryId !== undefined) {
      if (!isNonEmptyString(categoryId, 2, 60)) return sendError(res, "Invalid categoryId", 400);
      const catSnap = await adminDb.collection("categories").doc(categoryId.trim()).get();
      if (!catSnap.exists) return sendError(res, "Selected category does not exist", 400);
      updates.categoryId = categoryId.trim();
    }
    if (description !== undefined) {
      updates.description = typeof description === "string" ? description.trim().slice(0, 1000) : "";
    }
    if (retailPrice !== undefined) {
      if (!isPositiveNumber(retailPrice)) return sendError(res, "Retail price must be > 0", 400);
      updates.retailPrice = Math.round(retailPrice * 100) / 100;
    }
    if (wholesalePrice !== undefined) {
      if (!isPositiveNumber(wholesalePrice)) return sendError(res, "Wholesale price must be > 0", 400);
      updates.wholesalePrice = Math.round(wholesalePrice * 100) / 100;
    }
    if (stock !== undefined) {
      if (!isNonNegativeInteger(stock)) return sendError(res, "Stock must be an integer >= 0", 400);
      updates.stock = stock;
    }
    if (active !== undefined) {
      updates.active = Boolean(active);
    }

    await productRef.update(updates);
    const updatedSnap = await productRef.get();
    const d = updatedSnap.data()!;

    return sendSuccess(
      res,
      {
        product: {
          id: updatedSnap.id,
          name: d.name,
          sku: d.sku,
          categoryId: d.categoryId,
          description: d.description,
          retailPrice: Number(d.retailPrice ?? 0),
          wholesalePrice: Number(d.wholesalePrice ?? 0),
          stock: Number(d.stock ?? 0),
          imageUrl: d.imageUrl ?? "",
          imagePublicId: d.imagePublicId ?? null,
          active: d.active === true,
          updatedAt: serializeTimestamp(d.updatedAt),
        },
      },
      "Product updated successfully"
    );
  } catch (error) {
    console.error("Update product error:", error);
    return sendError(res, "Unable to update product", 500);
  }
}

export async function adminToggleProductStatus(req: AuthRequest, res: Response) {
  try {
    const productId = String(req.params.productId || "").trim();
    const { active } = req.body ?? {};
    if (!productId) return sendError(res, "Product ID is required", 400);
    if (typeof active !== "boolean") return sendError(res, "active boolean is required", 400);

    const productRef = adminDb.collection("products").doc(productId);
    const snap = await productRef.get();
    if (!snap.exists) return sendError(res, "Product not found", 404);

    await productRef.update({
      active,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return sendSuccess(res, { id: productId, active }, `Product ${active ? "activated" : "deactivated"}`);
  } catch (error) {
    console.error("Toggle product status error:", error);
    return sendError(res, "Unable to update product status", 500);
  }
}

export async function adminUploadProductImage(req: AuthRequest, res: Response) {
  try {
    const productId = String(req.params.productId || "").trim();
    if (!productId) return sendError(res, "Product ID is required", 400);

    const { imageDataUri } = req.body ?? {};
    const sanitized = sanitizeImageDataUri(imageDataUri);
    if (!sanitized) {
      return sendError(
        res,
        "Please upload a valid JPEG, PNG, or WebP image (max 5 MB)",
        400,
        "INVALID_IMAGE"
      );
    }

    const productRef = adminDb.collection("products").doc(productId);
    const snap = await productRef.get();
    if (!snap.exists) return sendError(res, "Product not found", 404);

    const existing = snap.data()!;
    const oldPublicId = typeof existing.imagePublicId === "string" ? existing.imagePublicId : null;

    const result = await cloudinary.uploader.upload(sanitized, {
      folder: "aquaflow/products",
      public_id: `${productId}_${Date.now()}`,
      overwrite: true,
      resource_type: "image",
      transformation: [{ quality: "auto", fetch_format: "auto" }],
    });

    await productRef.update({
      imageUrl: result.secure_url,
      imagePublicId: result.public_id,
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Clean up previous Cloudinary asset if different
    if (oldPublicId && oldPublicId !== result.public_id) {
      cloudinary.uploader.destroy(oldPublicId).catch((err) => {
        console.warn("Could not delete old Cloudinary asset:", err);
      });
    }

    return sendSuccess(
      res,
      {
        productId,
        imageUrl: result.secure_url,
        imagePublicId: result.public_id,
      },
      "Product image uploaded successfully"
    );
  } catch (error) {
    console.error("Upload product image error:", error);
    return sendError(res, "Unable to upload product image", 500);
  }
}

export async function adminListCategories(_req: AuthRequest, res: Response) {
  try {
    const [categoriesSnap, productsSnap] = await Promise.all([
      adminDb.collection("categories").get(),
      adminDb.collection("products").get(),
    ]);

    const counts: Record<string, number> = {};
    productsSnap.forEach((doc) => {
      const cat = String(doc.data().categoryId || "");
      counts[cat] = (counts[cat] || 0) + 1;
    });

    const categories = categoriesSnap.docs
      .map((doc) => {
        const d = doc.data();
        return {
          id: doc.id,
          name: d.name ?? doc.id,
          description: d.description ?? "",
          active: d.active !== false,
          productCount: counts[doc.id] || 0,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    return sendSuccess(res, { categories });
  } catch (error) {
    console.error("Admin list categories error:", error);
    return sendError(res, "Unable to load categories", 500);
  }
}

export async function adminCreateCategory(req: AuthRequest, res: Response) {
  try {
    const { name, id, description = "", active = true } = req.body ?? {};
    if (!isNonEmptyString(name, 2, 80)) {
      return sendError(res, "Category name is required", 400);
    }

    const catId = slugifyId(typeof id === "string" && id.trim() ? id : name);
    if (!catId) return sendError(res, "Invalid category ID", 400);

    const ref = adminDb.collection("categories").doc(catId);
    const existing = await ref.get();
    if (existing.exists) {
      return sendError(res, `Category '${catId}' already exists`, 409);
    }

    const data = {
      name: name.trim(),
      description: typeof description === "string" ? description.trim().slice(0, 300) : "",
      active: Boolean(active),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await ref.set(data);
    return sendSuccess(res, { category: { id: catId, ...data, productCount: 0 } }, "Category created", 201);
  } catch (error) {
    console.error("Create category error:", error);
    return sendError(res, "Unable to create category", 500);
  }
}

export async function adminUpdateCategory(req: AuthRequest, res: Response) {
  try {
    const categoryId = String(req.params.categoryId || "").trim();
    if (!categoryId) return sendError(res, "Category ID is required", 400);

    const ref = adminDb.collection("categories").doc(categoryId);
    const snap = await ref.get();
    if (!snap.exists) return sendError(res, "Category not found", 404);

    const { name, description, active } = req.body ?? {};
    const updates: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (name !== undefined) {
      if (!isNonEmptyString(name, 2, 80)) return sendError(res, "Invalid category name", 400);
      updates.name = name.trim();
    }
    if (description !== undefined) {
      updates.description = typeof description === "string" ? description.trim().slice(0, 300) : "";
    }
    if (active !== undefined) {
      updates.active = Boolean(active);
    }

    await ref.update(updates);
    const updated = await ref.get();
    return sendSuccess(res, { category: { id: updated.id, ...updated.data() } }, "Category updated");
  } catch (error) {
    console.error("Update category error:", error);
    return sendError(res, "Unable to update category", 500);
  }
}

export async function adminListUsers(_req: AuthRequest, res: Response) {
  try {
    const snapshot = await adminDb.collection("users").get();
    const users = snapshot.docs
      .map((doc) => {
        const u = doc.data();
        return {
          uid: doc.id,
          name: u.name ?? "",
          email: u.email ?? "",
          phone: u.phone ?? "",
          role: u.role ?? "customer",
          dealerStatus: u.dealerStatus ?? null,
          createdAt: serializeTimestamp(u.createdAt),
        };
      })
      .sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });

    return sendSuccess(res, { users, total: users.length });
  } catch (error) {
    console.error("Admin list users error:", error);
    return sendError(res, "Unable to load users", 500);
  }
}

export async function adminListDealers(_req: AuthRequest, res: Response) {
  try {
    const [appsSnap, usersSnap] = await Promise.all([
      adminDb.collection("dealerApplications").get(),
      adminDb.collection("users").where("role", "==", "dealer").get(),
    ]);

    const appMap = new Map<string, FirebaseFirestore.DocumentData>();
    appsSnap.forEach((doc) => {
      appMap.set(doc.id, { id: doc.id, ...doc.data() });
    });

    const dealers: Array<Record<string, unknown>> = [];
    const seen = new Set<string>();

    usersSnap.forEach((doc) => {
      seen.add(doc.id);
      const u = doc.data();
      const app = appMap.get(doc.id);
      dealers.push({
        userId: doc.id,
        ownerName: app?.ownerName || u.name || "",
        email: app?.email || u.email || "",
        phone: app?.phone || u.phone || "",
        businessName: app?.businessName || "",
        businessAddress: app?.businessAddress || "",
        gstNumber: app?.gstNumber || "",
        status: u.dealerStatus || app?.status || "pending",
        reviewNote: app?.reviewNote || "",
        createdAt: serializeTimestamp(app?.createdAt || u.createdAt),
        reviewedAt: serializeTimestamp(app?.reviewedAt),
      });
    });

    appMap.forEach((app, id) => {
      if (seen.has(id)) return;
      dealers.push({
        userId: app.userId || id,
        ownerName: app.ownerName || "",
        email: app.email || "",
        phone: app.phone || "",
        businessName: app.businessName || "",
        businessAddress: app.businessAddress || "",
        gstNumber: app.gstNumber || "",
        status: app.status || "pending",
        reviewNote: app.reviewNote || "",
        createdAt: serializeTimestamp(app.createdAt),
        reviewedAt: serializeTimestamp(app.reviewedAt),
      });
    });

    dealers.sort((a, b) => {
      const order: Record<string, number> = { pending: 0, approved: 1, rejected: 2 };
      const diff = (order[String(a.status)] ?? 3) - (order[String(b.status)] ?? 3);
      if (diff !== 0) return diff;
      const ta = a.createdAt ? new Date(String(a.createdAt)).getTime() : 0;
      const tb = b.createdAt ? new Date(String(b.createdAt)).getTime() : 0;
      return tb - ta;
    });

    return sendSuccess(res, { dealers, total: dealers.length });
  } catch (error) {
    console.error("Admin list dealers error:", error);
    return sendError(res, "Unable to load dealers", 500);
  }
}

export async function adminUpdateDealerStatus(req: AuthRequest, res: Response) {
  try {
    const userId = String(req.params.userId || "").trim();
    const { status, reviewNote = "" } = req.body ?? {};

    if (!userId) return sendError(res, "User ID is required", 400);
    if (status !== "approved" && status !== "rejected" && status !== "pending") {
      return sendError(res, "Status must be 'approved', 'rejected', or 'pending'", 400);
    }

    const userRef = adminDb.collection("users").doc(userId);
    const appRef = adminDb.collection("dealerApplications").doc(userId);
    const notifRef = adminDb.collection("notifications").doc();

    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return sendError(res, "User not found", 404);
    }

    const batch = adminDb.batch();
    batch.update(userRef, {
      role: "dealer",
      dealerStatus: status,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const appSnap = await appRef.get();
    if (appSnap.exists) {
      batch.update(appRef, {
        status,
        reviewNote: typeof reviewNote === "string" ? reviewNote.trim().slice(0, 300) : "",
        reviewedBy: req.user?.uid || "admin",
        reviewedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    batch.set(notifRef, {
      userId,
      type: `dealer_${status}`,
      title:
        status === "approved"
          ? "Dealer Application Approved"
          : status === "rejected"
          ? "Dealer Application Rejected"
          : "Dealer Application Updated",
      message:
        status === "approved"
          ? "Congratulations! Your dealer account is approved. Wholesale pricing is now unlocked."
          : status === "rejected"
          ? `Your dealer application was not approved.${reviewNote ? ` Reason: ${reviewNote}` : ""}`
          : "Your dealer application status has been updated to pending.",
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    return sendSuccess(
      res,
      { userId, status, reviewNote },
      `Dealer status updated to ${status}`
    );
  } catch (error) {
    console.error("Update dealer status error:", error);
    return sendError(res, "Unable to update dealer status", 500);
  }
}

export async function adminListOrders(_req: AuthRequest, res: Response) {
  try {
    const snapshot = await adminDb.collection("orders").get();
    const orders = snapshot.docs
      .map((doc) => {
        const o = doc.data();
        return {
          orderId: o.orderId || doc.id,
          userId: o.userId ?? "",
          customerName: o.customerName ?? "",
          customerEmail: o.customerEmail ?? "",
          customerPhone: o.customerPhone ?? "",
          customerType: o.customerType ?? "customer",
          items: Array.isArray(o.items) ? o.items : [],
          subtotal: Number(o.subtotal ?? 0),
          totalAmount: Number(o.totalAmount ?? 0),
          currency: o.currency ?? "INR",
          deliveryAddress: o.deliveryAddress ?? "",
          paymentStatus: o.paymentStatus ?? "pending",
          orderStatus: o.orderStatus ?? "payment_pending",
          razorpayOrderId: o.razorpayOrderId ?? "",
          razorpayPaymentId: o.razorpayPaymentId ?? null,
          failureReason: o.failureReason ?? null,
          paidAt: serializeTimestamp(o.paidAt),
          createdAt: serializeTimestamp(o.createdAt),
          updatedAt: serializeTimestamp(o.updatedAt),
        };
      })
      .sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });

    return sendSuccess(res, { orders, total: orders.length });
  } catch (error) {
    console.error("Admin list orders error:", error);
    return sendError(res, "Unable to load orders", 500);
  }
}

export async function adminUpdateOrderStatus(req: AuthRequest, res: Response) {
  try {
    const orderId = String(req.params.orderId || "").trim();
    const { orderStatus } = req.body ?? {};
    if (!orderId) return sendError(res, "Order ID is required", 400);
    if (typeof orderStatus !== "string" || !(orderStatus in ORDER_STATUS_TRANSITIONS)) {
      return sendError(res, "Invalid order status", 400);
    }

    const orderRef = adminDb.collection("orders").doc(orderId);
    const snap = await orderRef.get();
    if (!snap.exists) return sendError(res, "Order not found", 404);

    const existing = snap.data()!;
    const currentStatus = String(existing.orderStatus || "payment_pending");

    if (currentStatus === orderStatus) {
      return sendSuccess(res, { orderId, orderStatus }, "Order status unchanged");
    }

    const allowed = ORDER_STATUS_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(orderStatus)) {
      return sendError(
        res,
        `Cannot transition order from '${currentStatus}' to '${orderStatus}'`,
        400,
        "INVALID_TRANSITION"
      );
    }

    const batch = adminDb.batch();
    batch.update(orderRef, {
      orderStatus,
      updatedAt: FieldValue.serverTimestamp(),
    });

    batch.set(adminDb.collection("notifications").doc(), {
      userId: existing.userId,
      type: "order_status",
      title: "Order Status Updated",
      message: `Your order ${orderId.slice(0, 8).toUpperCase()} is now ${orderStatus.replace(/_/g, " ")}.`,
      orderId,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();
    return sendSuccess(res, { orderId, orderStatus }, "Order status updated");
  } catch (error) {
    console.error("Update order status error:", error);
    return sendError(res, "Unable to update order status", 500);
  }
}

import crypto from "crypto";
import { Response } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../config/firebase";
import { razorpay, razorpayKeyId } from "../config/razorpay";
import { AuthRequest } from "../middleware/authMiddleware";
import { sendError, sendSuccess, serializeTimestamp } from "../utils/apiResponse";
import { formatDeliveryAddress } from "../utils/validation";
import { OrderItem } from "../types";

export function verifyRazorpaySignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  razorpaySignature: string,
  secret: string
): boolean {
  const body = `${razorpayOrderId}|${razorpayPaymentId}`;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(razorpaySignature, "utf8");

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

function serializeOrder(id: string, data: FirebaseFirestore.DocumentData) {
  return {
    orderId: data.orderId || id,
    userId: data.userId ?? "",
    customerName: data.customerName ?? "",
    customerEmail: data.customerEmail ?? "",
    customerPhone: data.customerPhone ?? "",
    customerType: data.customerType ?? "customer",
    items: Array.isArray(data.items) ? data.items : [],
    subtotal: Number(data.subtotal ?? 0),
    totalAmount: Number(data.totalAmount ?? 0),
    currency: data.currency ?? "INR",
    deliveryAddress: data.deliveryAddress ?? "",
    paymentStatus: data.paymentStatus ?? "pending",
    orderStatus: data.orderStatus ?? "payment_pending",
    razorpayOrderId: data.razorpayOrderId ?? "",
    razorpayPaymentId: data.razorpayPaymentId ?? null,
    failureReason: data.failureReason ?? null,
    paidAt: serializeTimestamp(data.paidAt),
    createdAt: serializeTimestamp(data.createdAt),
    updatedAt: serializeTimestamp(data.updatedAt),
  };
}

export async function createPaymentOrder(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) {
      return sendError(res, "User authentication required", 401, "AUTH_REQUIRED");
    }

    const formattedAddress = formatDeliveryAddress(
      req.body?.deliveryAddress ?? req.body?.address
    );

    if (!formattedAddress) {
      return sendError(
        res,
        "Please provide a valid complete delivery address (at least 10 characters)",
        400,
        "INVALID_ADDRESS"
      );
    }

    // 1. Load authoritative user profile from Firestore
    const userSnap = await adminDb.collection("users").doc(uid).get();
    if (!userSnap.exists) {
      return sendError(res, "User profile not found", 404, "USER_NOT_FOUND");
    }

    const user = userSnap.data()!;
    const isDealer = user.role === "dealer";

    if (isDealer && user.dealerStatus !== "approved") {
      return sendError(
        res,
        "Dealer account is not approved for wholesale ordering",
        403,
        "DEALER_NOT_APPROVED"
      );
    }

    if (user.role !== "customer" && !isDealer && !req.user?.isAdmin) {
      return sendError(res, "Invalid account role for checkout", 403, "INVALID_ROLE");
    }

    // 2. Read cart from Firestore (never trust client-sent items or prices)
    const cartSnap = await adminDb
      .collection("carts")
      .doc(uid)
      .collection("items")
      .get();

    if (cartSnap.empty) {
      return sendError(res, "Your cart is empty", 400, "EMPTY_CART");
    }

    // 3. Validate products, stock, and compute server-side pricing
    const orderItems: OrderItem[] = [];
    let subtotal = 0;

    for (const cartDoc of cartSnap.docs) {
      const cartItem = cartDoc.data();
      const quantity = cartItem.quantity;

      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
        return sendError(res, "Invalid cart quantity detected", 400, "INVALID_QUANTITY");
      }

      const productSnap = await adminDb.collection("products").doc(cartDoc.id).get();
      if (!productSnap.exists) {
        return sendError(res, "A product in your cart no longer exists", 400, "PRODUCT_MISSING");
      }

      const product = productSnap.data()!;
      if (product.active !== true) {
        return sendError(
          res,
          `${product.name} is currently unavailable`,
          400,
          "PRODUCT_UNAVAILABLE"
        );
      }

      if (typeof product.stock !== "number" || product.stock < quantity) {
        return sendError(
          res,
          `Insufficient stock for ${product.name} (${product.stock ?? 0} available)`,
          400,
          "INSUFFICIENT_STOCK"
        );
      }

      const unitPrice = isDealer
        ? Number(product.wholesalePrice)
        : Number(product.retailPrice);

      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        return sendError(res, `Invalid price for ${product.name}`, 400, "INVALID_PRICE");
      }

      const itemTotal = Math.round(unitPrice * quantity * 100) / 100;
      subtotal = Math.round((subtotal + itemTotal) * 100) / 100;

      orderItems.push({
        productId: productSnap.id,
        name: product.name,
        sku: product.sku,
        imageUrl: product.imageUrl || "",
        quantity,
        unitPrice,
        total: itemTotal,
      });
    }

    const amountInPaise = Math.round(subtotal * 100);
    if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
      return sendError(res, "Invalid order amount", 400, "INVALID_AMOUNT");
    }

    // 4. Create Razorpay Test Mode order
    const razorpayOrder = await razorpay.orders.create({
      amount: amountInPaise,
      currency: "INR",
      receipt: `af_${uid.slice(0, 8)}_${Date.now()}`,
      notes: {
        firebaseUid: uid,
        customerType: isDealer ? "dealer" : "customer",
      },
    });

    // 5. Persist pending order in Firestore
    const orderRef = adminDb.collection("orders").doc();
    const customerName = user.name || req.user?.name || "";
    const customerEmail = user.email || req.user?.email || "";
    const customerPhone = user.phone || req.user?.phone || "";

    await orderRef.set({
      orderId: orderRef.id,
      userId: uid,
      customerName,
      customerEmail,
      customerPhone,
      customerType: isDealer ? "dealer" : "customer",
      items: orderItems,
      subtotal,
      totalAmount: subtotal,
      currency: "INR",
      deliveryAddress: formattedAddress,
      paymentStatus: "pending",
      orderStatus: "payment_pending",
      razorpayOrderId: razorpayOrder.id,
      razorpayPaymentId: null,
      failureReason: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return sendSuccess(
      res,
      {
        orderId: orderRef.id,
        razorpayOrderId: razorpayOrder.id,
        amount: amountInPaise,
        subtotal,
        currency: "INR",
        keyId: razorpayKeyId,
        customerName,
        customerEmail,
        customerPhone,
        items: orderItems,
      },
      "Payment order created successfully",
      201
    );
  } catch (error) {
    console.error("Create payment order error:", error);
    return sendError(res, "Unable to create payment order", 500, "PAYMENT_ORDER_ERROR");
  }
}

export async function verifyPayment(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) {
      return sendError(res, "User authentication required", 401, "AUTH_REQUIRED");
    }

    const {
      orderId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    } = req.body ?? {};

    if (
      typeof orderId !== "string" || !orderId.trim() ||
      typeof razorpayOrderId !== "string" || !razorpayOrderId.trim() ||
      typeof razorpayPaymentId !== "string" || !razorpayPaymentId.trim() ||
      typeof razorpaySignature !== "string" || !razorpaySignature.trim()
    ) {
      return sendError(
        res,
        "Missing required payment verification fields",
        400,
        "MISSING_PAYMENT_FIELDS"
      );
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      return sendError(res, "Payment gateway configuration missing", 500, "CONFIG_ERROR");
    }

    const orderRef = adminDb.collection("orders").doc(orderId.trim());
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      return sendError(res, "Order not found", 404, "ORDER_NOT_FOUND");
    }

    const existingOrder = orderSnap.data()!;
    if (existingOrder.userId !== uid && !req.user?.isAdmin) {
      return sendError(res, "Not authorized to verify this order", 403, "FORBIDDEN");
    }

    if (existingOrder.razorpayOrderId !== razorpayOrderId.trim()) {
      return sendError(res, "Order ID mismatch", 400, "ORDER_MISMATCH");
    }

    // Verify cryptographic HMAC-SHA256 signature BEFORE mutating state
    const isValidSignature = verifyRazorpaySignature(
      razorpayOrderId.trim(),
      razorpayPaymentId.trim(),
      razorpaySignature.trim(),
      keySecret
    );

    if (!isValidSignature) {
      await orderRef.update({
        paymentStatus: "failed",
        orderStatus: "payment_failed",
        failureReason: "Invalid payment signature",
        updatedAt: FieldValue.serverTimestamp(),
      });
      return sendError(res, "Invalid payment signature", 400, "INVALID_SIGNATURE");
    }

    // Idempotent atomic transaction: check already-paid, verify stock, decrement stock, save payment, clear cart
    const cartItemsSnap = await adminDb
      .collection("carts")
      .doc(existingOrder.userId)
      .collection("items")
      .get();

    const paymentRef = adminDb.collection("payments").doc(razorpayPaymentId.trim());
    const notificationRef = adminDb.collection("notifications").doc();

    const txResult = await adminDb.runTransaction(async (tx) => {
      const freshOrderSnap = await tx.get(orderRef);
      if (!freshOrderSnap.exists) {
        throw new Error("ORDER_NOT_FOUND");
      }

      const freshOrder = freshOrderSnap.data()!;

      // Idempotency: if already verified with the same payment ID, return success without double-decrementing stock
      if (freshOrder.paymentStatus === "paid") {
        if (freshOrder.razorpayPaymentId === razorpayPaymentId.trim()) {
          return { alreadyProcessed: true, order: freshOrder };
        }
        throw new Error("DUPLICATE_PAYMENT");
      }

      const items: OrderItem[] = Array.isArray(freshOrder.items) ? freshOrder.items : [];

      // Read all product documents first inside the transaction
      const productSnaps = await Promise.all(
        items.map((item) =>
          tx.get(adminDb.collection("products").doc(item.productId))
        )
      );

      // Validate stock for every line item
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const snap = productSnaps[i];
        if (!snap.exists) {
          throw new Error(`PRODUCT_MISSING:${item.name}`);
        }
        const productData = snap.data()!;
        const currentStock = Number(productData.stock ?? 0);
        if (currentStock < item.quantity) {
          throw new Error(`INSUFFICIENT_STOCK:${item.name}:${currentStock}`);
        }
      }

      // Decrement stock safely
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const productRef = adminDb.collection("products").doc(item.productId);
        tx.update(productRef, {
          stock: FieldValue.increment(-item.quantity),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      // Record verified payment
      tx.set(paymentRef, {
        paymentId: razorpayPaymentId.trim(),
        orderId: orderRef.id,
        userId: freshOrder.userId,
        razorpayOrderId: razorpayOrderId.trim(),
        razorpayPaymentId: razorpayPaymentId.trim(),
        amount: Math.round(Number(freshOrder.totalAmount) * 100),
        amountInRupees: Number(freshOrder.totalAmount),
        currency: freshOrder.currency || "INR",
        status: "verified",
        createdAt: FieldValue.serverTimestamp(),
      });

      // Update order status
      tx.update(orderRef, {
        paymentStatus: "paid",
        orderStatus: "confirmed",
        razorpayPaymentId: razorpayPaymentId.trim(),
        failureReason: null,
        paidAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Clear user cart inside transaction
      cartItemsSnap.docs.forEach((cartDoc) => {
        tx.delete(cartDoc.ref);
      });

      // Record confirmation notification
      tx.set(notificationRef, {
        userId: freshOrder.userId,
        type: "order_confirmed",
        title: "Order Confirmed",
        message: `Your order ${orderRef.id.slice(0, 8).toUpperCase()} for ₹${Number(freshOrder.totalAmount).toLocaleString("en-IN")} has been confirmed.`,
        orderId: orderRef.id,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      });

      return { alreadyProcessed: false, order: freshOrder };
    });

    const finalOrderSnap = await orderRef.get();
    return sendSuccess(
      res,
      {
        orderId: orderRef.id,
        paymentId: razorpayPaymentId.trim(),
        alreadyProcessed: txResult.alreadyProcessed,
        order: serializeOrder(orderRef.id, finalOrderSnap.data()!),
      },
      txResult.alreadyProcessed
        ? "Payment already verified"
        : "Payment verified and order confirmed"
    );
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "ORDER_NOT_FOUND") {
      return sendError(res, "Order not found", 404, "ORDER_NOT_FOUND");
    }
    if (msg === "DUPLICATE_PAYMENT") {
      return sendError(
        res,
        "This order has already been paid with a different payment",
        409,
        "DUPLICATE_PAYMENT"
      );
    }
    if (msg.startsWith("PRODUCT_MISSING:")) {
      return sendError(res, `Product unavailable: ${msg.split(":")[1]}`, 400, "PRODUCT_MISSING");
    }
    if (msg.startsWith("INSUFFICIENT_STOCK:")) {
      const parts = msg.split(":");
      return sendError(
        res,
        `Insufficient stock for ${parts[1]} (${parts[2]} available)`,
        409,
        "INSUFFICIENT_STOCK"
      );
    }
    console.error("Verify payment error:", error);
    return sendError(res, "Unable to verify payment", 500, "VERIFY_ERROR");
  }
}

export async function reportPaymentFailure(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) return sendError(res, "Authentication required", 401);

    const { orderId, status, reason } = req.body ?? {};
    if (typeof orderId !== "string" || !orderId.trim()) {
      return sendError(res, "Order ID is required", 400);
    }

    const orderRef = adminDb.collection("orders").doc(orderId.trim());
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) return sendError(res, "Order not found", 404);

    const order = orderSnap.data()!;
    if (order.userId !== uid && !req.user?.isAdmin) {
      return sendError(res, "Not authorized", 403);
    }

    // Never overwrite a paid order
    if (order.paymentStatus === "paid") {
      return sendSuccess(res, { order: serializeOrder(orderRef.id, order) }, "Order is already paid");
    }

    const isCancelled = status === "cancelled";
    await orderRef.update({
      paymentStatus: isCancelled ? "cancelled" : "failed",
      orderStatus: isCancelled ? "cancelled" : "payment_failed",
      failureReason:
        typeof reason === "string" ? reason.trim().slice(0, 300) : isCancelled ? "Payment cancelled by user" : "Payment failed",
      updatedAt: FieldValue.serverTimestamp(),
    });

    const updated = await orderRef.get();
    return sendSuccess(
      res,
      { order: serializeOrder(orderRef.id, updated.data()!) },
      "Order payment status updated"
    );
  } catch (error) {
    console.error("Report payment failure error:", error);
    return sendError(res, "Unable to update payment status", 500);
  }
}

export async function listMyOrders(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) return sendError(res, "Authentication required", 401);

    const snapshot = await adminDb
      .collection("orders")
      .where("userId", "==", uid)
      .get();

    const orders = snapshot.docs
      .map((doc) => serializeOrder(doc.id, doc.data()))
      .sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });

    return sendSuccess(res, { orders, total: orders.length });
  } catch (error) {
    console.error("List my orders error:", error);
    return sendError(res, "Unable to load orders", 500);
  }
}

export async function getMyOrderById(req: AuthRequest, res: Response) {
  try {
    const uid = req.user?.uid;
    if (!uid) return sendError(res, "Authentication required", 401);

    const orderId = String(req.params.orderId || "").trim();
    if (!orderId) return sendError(res, "Order ID is required", 400);

    const orderSnap = await adminDb.collection("orders").doc(orderId).get();
    if (!orderSnap.exists) return sendError(res, "Order not found", 404);

    const order = orderSnap.data()!;
    if (order.userId !== uid && !req.user?.isAdmin) {
      return sendError(res, "Not authorized to view this order", 403);
    }

    return sendSuccess(res, { order: serializeOrder(orderSnap.id, order) });
  } catch (error) {
    console.error("Get order detail error:", error);
    return sendError(res, "Unable to load order", 500);
  }
}

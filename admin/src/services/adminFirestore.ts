import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { auth, db } from "../config/firebase";
import type {
  Category,
  DashboardStats,
  DealerRecord,
  OrderRecord,
  Product,
  UserRecord,
} from "../types";

function serializeTime(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "_seconds" in value &&
    typeof (value as { _seconds: number })._seconds === "number"
  ) {
    return new Date((value as { _seconds: number })._seconds * 1000).toISOString();
  }
  return null;
}

function slugifyId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function mapProductDoc(id: string, d: Record<string, any>): Product {
  return {
    id,
    name: String(d.name ?? ""),
    sku: String(d.sku ?? ""),
    categoryId: String(d.categoryId ?? ""),
    description: String(d.description ?? ""),
    retailPrice: Number(d.retailPrice ?? 0),
    wholesalePrice: Number(d.wholesalePrice ?? 0),
    stock: Number(d.stock ?? 0),
    imageUrl: String(d.imageUrl ?? ""),
    imagePublicId: typeof d.imagePublicId === "string" ? d.imagePublicId : null,
    active: d.active === true,
    updatedAt: serializeTime(d.updatedAt),
  };
}

export function mapCategoryDocs(
  rawCategories: Array<{ id: string; data: Record<string, any> }>,
  products: Product[]
): Category[] {
  const counts: Record<string, number> = {};
  for (const p of products) {
    counts[p.categoryId] = (counts[p.categoryId] || 0) + 1;
  }

  return rawCategories
    .map(({ id, data }) => ({
      id,
      name: String(data.name ?? id),
      description: String(data.description ?? ""),
      active: data.active !== false,
      productCount: counts[id] || 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function mapUserDoc(id: string, u: Record<string, any>): UserRecord {
  return {
    uid: id,
    name: String(u.name ?? ""),
    email: String(u.email ?? ""),
    phone: String(u.phone ?? ""),
    role: String(u.role ?? "customer"),
    dealerStatus: typeof u.dealerStatus === "string" ? u.dealerStatus : null,
    createdAt: serializeTime(u.createdAt),
  };
}

export function mapOrderDoc(id: string, d: Record<string, any>): OrderRecord {
  return {
    orderId: String(d.orderId || id),
    userId: String(d.userId || ""),
    customerName: String(d.customerName || ""),
    customerEmail: String(d.customerEmail || ""),
    customerPhone: String(d.customerPhone || ""),
    customerType: String(d.customerType || "customer"),
    items: Array.isArray(d.items) ? d.items : [],
    subtotal: Number(d.subtotal || 0),
    totalAmount: Number(d.totalAmount || 0),
    currency: String(d.currency || "INR"),
    deliveryAddress: String(d.deliveryAddress || ""),
    paymentStatus: String(d.paymentStatus || "pending"),
    orderStatus: String(d.orderStatus || "payment_pending"),
    razorpayOrderId: String(d.razorpayOrderId || ""),
    razorpayPaymentId: d.razorpayPaymentId ? String(d.razorpayPaymentId) : null,
    createdAt: serializeTime(d.createdAt),
  };
}

export function mergeDealers(
  usersRaw: Array<{ id: string; data: Record<string, any> }>,
  appsRaw: Array<{ id: string; data: Record<string, any> }>
): DealerRecord[] {
  const appMap = new Map<string, Record<string, any>>();
  for (const app of appsRaw) {
    appMap.set(app.id, app.data);
  }

  const dealers: DealerRecord[] = [];
  const seen = new Set<string>();

  for (const uDoc of usersRaw) {
    const u = uDoc.data;
    if (u.role !== "dealer") continue;
    seen.add(uDoc.id);
    const app = appMap.get(uDoc.id);
    const rawStatus = u.dealerStatus || app?.status || "pending";
    const status =
      rawStatus === "approved" || rawStatus === "rejected" ? rawStatus : "pending";
    dealers.push({
      userId: uDoc.id,
      ownerName: String(app?.ownerName || u.name || ""),
      email: String(app?.email || u.email || ""),
      phone: String(app?.phone || u.phone || ""),
      businessName: String(app?.businessName || ""),
      businessAddress: String(app?.businessAddress || ""),
      gstNumber: String(app?.gstNumber || ""),
      status,
      reviewNote: String(app?.reviewNote || ""),
      createdAt: serializeTime(app?.createdAt || u.createdAt),
      reviewedAt: serializeTime(app?.reviewedAt),
    });
  }

  for (const appDoc of appsRaw) {
    if (seen.has(appDoc.id)) continue;
    const app = appDoc.data;
    const rawStatus = app.status || "pending";
    const status =
      rawStatus === "approved" || rawStatus === "rejected" ? rawStatus : "pending";
    dealers.push({
      userId: String(app.userId || appDoc.id),
      ownerName: String(app.ownerName || ""),
      email: String(app.email || ""),
      phone: String(app.phone || ""),
      businessName: String(app.businessName || ""),
      businessAddress: String(app.businessAddress || ""),
      gstNumber: String(app.gstNumber || ""),
      status,
      reviewNote: String(app.reviewNote || ""),
      createdAt: serializeTime(app.createdAt),
      reviewedAt: serializeTime(app.reviewedAt),
    });
  }

  const statusOrder: Record<string, number> = { pending: 0, approved: 1, rejected: 2 };
  dealers.sort((a, b) => {
    const diff = (statusOrder[a.status] ?? 3) - (statusOrder[b.status] ?? 3);
    if (diff !== 0) return diff;
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta;
  });

  return dealers;
}

export function computeDashboardStats(input: {
  products: Product[];
  categories: Category[];
  users: UserRecord[];
  dealers: DealerRecord[];
  orders: OrderRecord[];
}): DashboardStats {
  const { products, categories, users, dealers, orders } = input;

  let activeProducts = 0;
  let lowStockProducts = 0;
  let outOfStockProducts = 0;
  for (const p of products) {
    if (p.active) activeProducts++;
    if (p.stock <= 0) outOfStockProducts++;
    else if (p.stock <= 10) lowStockProducts++;
  }

  let customers = 0;
  let approvedDealers = 0;
  let pendingDealers = 0;
  for (const u of users) {
    if (u.role === "dealer") {
      if (u.dealerStatus === "approved") approvedDealers++;
      else if (u.dealerStatus === "pending") pendingDealers++;
    } else if (u.role !== "admin") {
      customers++;
    }
  }

  let paidOrders = 0;
  let pendingFulfillment = 0;
  let totalRevenue = 0;
  for (const o of orders) {
    if (o.paymentStatus === "paid") {
      paidOrders++;
      totalRevenue += Number(o.totalAmount || 0);
    }
    if (o.orderStatus === "confirmed" || o.orderStatus === "processing") {
      pendingFulfillment++;
    }
  }

  const pendingApps = dealers.filter((d) => d.status === "pending").length;

  return {
    products: {
      total: products.length,
      active: activeProducts,
      lowStock: lowStockProducts,
      outOfStock: outOfStockProducts,
    },
    categories: { total: categories.length },
    users: {
      total: users.length,
      customers,
      approvedDealers,
      pendingDealers,
    },
    dealerApplications: {
      total: dealers.length,
      pending: pendingApps,
    },
    orders: {
      total: orders.length,
      paid: paidOrders,
      pendingFulfillment,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
    },
    recentOrders: orders.slice(0, 6).map((o) => ({
      orderId: o.orderId,
      customerName: o.customerName,
      customerType: o.customerType,
      totalAmount: o.totalAmount,
      paymentStatus: o.paymentStatus,
      orderStatus: o.orderStatus,
      createdAt: o.createdAt,
    })),
  };
}

export async function fetchAllFromFirestore() {
  const [productsSnap, categoriesSnap, usersSnap, appsSnap, ordersSnap] =
    await Promise.all([
      getDocs(collection(db, "products")),
      getDocs(collection(db, "categories")),
      getDocs(collection(db, "users")),
      getDocs(collection(db, "dealerApplications")),
      getDocs(collection(db, "orders")),
    ]);

  const products = productsSnap.docs
    .map((d) => mapProductDoc(d.id, d.data()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const categories = mapCategoryDocs(
    categoriesSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
    products
  );

  const usersRaw = usersSnap.docs.map((d) => ({ id: d.id, data: d.data() }));
  const appsRaw = appsSnap.docs.map((d) => ({ id: d.id, data: d.data() }));

  const users = usersRaw
    .map((u) => mapUserDoc(u.id, u.data))
    .sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tb - ta;
    });

  const dealers = mergeDealers(usersRaw, appsRaw);

  const orders = ordersSnap.docs
    .map((d) => mapOrderDoc(d.id, d.data()))
    .sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tb - ta;
    });

  return { products, categories, users, dealers, orders };
}

export function subscribeToAdminCollections(handlers: {
  onProducts: (products: Product[]) => void;
  onRawCategories: (raw: Array<{ id: string; data: Record<string, any> }>) => void;
  onUsersRaw: (raw: Array<{ id: string; data: Record<string, any> }>) => void;
  onAppsRaw: (raw: Array<{ id: string; data: Record<string, any> }>) => void;
  onOrders: (orders: OrderRecord[]) => void;
  onError: (label: string, err: Error) => void;
}): () => void {
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      collection(db, "products"),
      (snap) => {
        const list = snap.docs
          .map((d) => mapProductDoc(d.id, d.data()))
          .sort((a, b) => a.name.localeCompare(b.name));
        handlers.onProducts(list);
      },
      (err) => handlers.onError("products", err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, "categories"),
      (snap) => {
        handlers.onRawCategories(snap.docs.map((d) => ({ id: d.id, data: d.data() })));
      },
      (err) => handlers.onError("categories", err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, "users"),
      (snap) => {
        handlers.onUsersRaw(snap.docs.map((d) => ({ id: d.id, data: d.data() })));
      },
      (err) => handlers.onError("users", err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, "dealerApplications"),
      (snap) => {
        handlers.onAppsRaw(snap.docs.map((d) => ({ id: d.id, data: d.data() })));
      },
      (err) => handlers.onError("dealerApplications", err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, "orders"),
      (snap) => {
        const list = snap.docs
          .map((d) => mapOrderDoc(d.id, d.data()))
          .sort((a, b) => {
            const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return tb - ta;
          });
        handlers.onOrders(list);
      },
      (err) => handlers.onError("orders", err)
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function fsCreateProduct(payload: {
  name: string;
  sku: string;
  categoryId: string;
  description: string;
  retailPrice: number;
  wholesalePrice: number;
  stock: number;
  active: boolean;
}) {
  const skuClean = payload.sku.trim().toUpperCase();
  const existingSku = await getDocs(
    query(collection(db, "products"), where("sku", "==", skuClean))
  );
  if (!existingSku.empty) {
    throw new Error(`SKU ${skuClean} already exists`);
  }

  const docId =
    slugifyId(`${payload.categoryId}-${skuClean}`) || doc(collection(db, "products")).id;
  await setDoc(doc(db, "products", docId), {
    name: payload.name.trim(),
    sku: skuClean,
    categoryId: payload.categoryId.trim(),
    description: payload.description.trim(),
    retailPrice: Math.round(payload.retailPrice * 100) / 100,
    wholesalePrice: Math.round(payload.wholesalePrice * 100) / 100,
    stock: Math.round(payload.stock),
    imageUrl: "",
    imagePublicId: null,
    active: Boolean(payload.active),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function fsUpdateProduct(
  productId: string,
  payload: {
    name: string;
    sku: string;
    categoryId: string;
    description: string;
    retailPrice: number;
    wholesalePrice: number;
    stock: number;
    active: boolean;
  }
) {
  await updateDoc(doc(db, "products", productId), {
    name: payload.name.trim(),
    sku: payload.sku.trim().toUpperCase(),
    categoryId: payload.categoryId.trim(),
    description: payload.description.trim(),
    retailPrice: Math.round(payload.retailPrice * 100) / 100,
    wholesalePrice: Math.round(payload.wholesalePrice * 100) / 100,
    stock: Math.round(payload.stock),
    active: Boolean(payload.active),
    updatedAt: serverTimestamp(),
  });
}

export async function fsToggleProductStatus(productId: string, active: boolean) {
  await updateDoc(doc(db, "products", productId), {
    active,
    updatedAt: serverTimestamp(),
  });
}

export async function fsCreateCategory(name: string, description: string) {
  const catId = slugifyId(name);
  if (!catId) throw new Error("Invalid category name.");
  const ref = doc(db, "categories", catId);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    throw new Error(`Category '${catId}' already exists`);
  }
  await setDoc(ref, {
    name: name.trim(),
    description: description.trim(),
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function fsToggleCategory(categoryId: string, active: boolean) {
  await updateDoc(doc(db, "categories", categoryId), {
    active,
    updatedAt: serverTimestamp(),
  });
}

export async function fsUpdateDealerStatus(
  userId: string,
  status: "approved" | "rejected",
  reviewNote: string
) {
  const batch = writeBatch(db);
  const userRef = doc(db, "users", userId);
  const appRef = doc(db, "dealerApplications", userId);
  const notifRef = doc(collection(db, "notifications"));

  batch.update(userRef, {
    role: "dealer",
    dealerStatus: status,
    updatedAt: serverTimestamp(),
  });

  const appSnap = await getDoc(appRef);
  if (appSnap.exists()) {
    batch.update(appRef, {
      status,
      reviewNote: reviewNote.trim().slice(0, 300),
      reviewedBy: auth.currentUser?.uid || "admin",
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(notifRef, {
    userId,
    type: `dealer_${status}`,
    title:
      status === "approved"
        ? "Dealer Application Approved"
        : "Dealer Application Rejected",
    message:
      status === "approved"
        ? "Congratulations! Your dealer account is approved. Wholesale pricing is now unlocked."
        : `Your dealer application was not approved.${reviewNote ? ` Reason: ${reviewNote}` : ""}`,
    read: false,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
}

export async function fsUpdateOrderStatus(orderId: string, orderStatus: string) {
  const orderRef = doc(db, "orders", orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) throw new Error("Order not found.");

  const data = snap.data();
  const batch = writeBatch(db);
  batch.update(orderRef, {
    orderStatus,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(collection(db, "notifications")), {
    userId: data.userId || "",
    type: "order_status",
    title: "Order Status Updated",
    message: `Your order ${orderId.slice(0, 8).toUpperCase()} is now ${orderStatus.replace(/_/g, " ")}.`,
    orderId,
    read: false,
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

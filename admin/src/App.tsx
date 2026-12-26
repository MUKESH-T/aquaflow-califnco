import React, { useEffect, useMemo, useState } from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import { auth } from "./config/firebase";
import {
  adminRequest,
  formatCurrency,
  formatDate,
  isApiConfigured,
  isApiUnreachableError,
  optimizeCloudinaryUrl,
} from "./services/adminApi";
import {
  computeDashboardStats,
  fetchAllFromFirestore,
  fsCreateCategory,
  fsCreateProduct,
  fsToggleCategory,
  fsToggleProductStatus,
  fsUpdateDealerStatus,
  fsUpdateOrderStatus,
  fsUpdateProduct,
  mapCategoryDocs,
  mapUserDoc,
  mergeDealers,
  subscribeToAdminCollections,
} from "./services/adminFirestore";
import type {
  Category,
  DealerRecord,
  OrderRecord,
  Product,
  UserRecord,
} from "./types";

type TabKey = "dashboard" | "products" | "categories" | "dealers" | "orders" | "users";

function badgeClass(status: string): string {
  switch (status) {
    case "paid":
    case "confirmed":
    case "delivered":
    case "approved":
    case "active":
      return "badge badge-success";
    case "processing":
    case "shipped":
    case "dealer":
      return "badge badge-info";
    case "pending":
    case "payment_pending":
      return "badge badge-warning";
    case "failed":
    case "payment_failed":
    case "cancelled":
    case "rejected":
    case "inactive":
      return "badge badge-danger";
    default:
      return "badge badge-info";
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState("");

  // Login form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  // Navigation & global alerts
  const [tab, setTab] = useState<TabKey>("dashboard");
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Data state
  const [products, setProducts] = useState<Product[]>([]);
  const [rawCategories, setRawCategories] = useState<
    Array<{ id: string; data: Record<string, any> }>
  >([]);
  const [usersRaw, setUsersRaw] = useState<
    Array<{ id: string; data: Record<string, any> }>
  >([]);
  const [appsRaw, setAppsRaw] = useState<
    Array<{ id: string; data: Record<string, any> }>
  >([]);
  const [categoriesFallback, setCategoriesFallback] = useState<Category[]>([]);
  const [dealersFallback, setDealersFallback] = useState<DealerRecord[]>([]);
  const [usersFallback, setUsersFallback] = useState<UserRecord[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [syncMode, setSyncMode] = useState<"firestore" | "api" | "loading">("loading");
  const [firestoreError, setFirestoreError] = useState("");

  // Filters
  const [productSearch, setProductSearch] = useState("");
  const [productCategoryFilter, setProductCategoryFilter] = useState("all");
  const [dealerFilter, setDealerFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [userSearch, setUserSearch] = useState("");

  // Product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productForm, setProductForm] = useState({
    name: "",
    sku: "",
    categoryId: "purifiers",
    description: "",
    retailPrice: "",
    wholesalePrice: "",
    stock: "",
    active: true,
    imageDataUri: "",
  });
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploadingImageFor, setUploadingImageFor] = useState<string | null>(null);

  // Category modal state
  const [catForm, setCatForm] = useState({ name: "", description: "" });
  const [savingCat, setSavingCat] = useState(false);

  // Order detail modal
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);

  const flash = (type: "success" | "error", text: string) => {
    setMessage({ type, text });
    window.setTimeout(() => {
      setMessage((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthError("");
      if (!currentUser) {
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      try {
        const tokenResult = await currentUser.getIdTokenResult(true);
        if (tokenResult.claims.admin === true) {
          setIsAdmin(true);
        } else {
          setIsAdmin(false);
          setAuthError(
            "This account does not have admin privileges. Grant the admin claim via backend script: npm run set:admin -- <email>"
          );
        }
      } catch {
        setIsAdmin(false);
        setAuthError("Unable to verify admin privileges.");
      } finally {
        setAuthReady(true);
      }
    });

    return unsub;
  }, []);

  const categories = useMemo(() => {
    if (rawCategories.length > 0) {
      return mapCategoryDocs(rawCategories, products);
    }
    return categoriesFallback;
  }, [rawCategories, products, categoriesFallback]);

  const users = useMemo(() => {
    if (usersRaw.length > 0) {
      return usersRaw
        .map((u) => mapUserDoc(u.id, u.data))
        .sort((a, b) => {
          const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return tb - ta;
        });
    }
    return usersFallback;
  }, [usersRaw, usersFallback]);

  const dealers = useMemo(() => {
    if (usersRaw.length > 0 || appsRaw.length > 0) {
      return mergeDealers(usersRaw, appsRaw);
    }
    return dealersFallback;
  }, [usersRaw, appsRaw, dealersFallback]);

  const stats = useMemo(
    () =>
      computeDashboardStats({
        products,
        categories,
        users,
        dealers,
        orders,
      }),
    [products, categories, users, dealers, orders]
  );

  const loadAll = async () => {
    setLoadingData(true);
    setFirestoreError("");

    let apiOk = false;
    if (isApiConfigured()) {
      try {
        const [prodsRes, catsRes, dealersRes, usersRes, ordersRes] =
          await Promise.all([
            adminRequest<{ products: Product[] }>("/api/admin/products"),
            adminRequest<{ categories: Category[] }>("/api/admin/categories"),
            adminRequest<{ dealers: DealerRecord[] }>("/api/admin/dealers"),
            adminRequest<{ users: UserRecord[] }>("/api/admin/users"),
            adminRequest<{ orders: OrderRecord[] }>("/api/admin/orders"),
          ]);

        setProducts(prodsRes.products);
        setCategoriesFallback(catsRes.categories);
        setDealersFallback(dealersRes.dealers);
        setUsersFallback(usersRes.users);
        setOrders(ordersRes.orders);
        setSyncMode("api");
        apiOk = true;
      } catch (err) {
        if (!isApiUnreachableError(err)) {
          flash("error", err instanceof Error ? err.message : "Backend API error");
        }
      }
    }

    if (!apiOk) {
      try {
        const data = await fetchAllFromFirestore();
        setProducts(data.products);
        setCategoriesFallback(data.categories);
        setDealersFallback(data.dealers);
        setUsersFallback(data.users);
        setOrders(data.orders);
        setSyncMode("firestore");
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Failed to load admin data from Firestore.";
        setFirestoreError(msg);
        flash("error", msg);
      }
    }

    setLoadingData(false);
  };

  useEffect(() => {
    if (!isAdmin) return;
    loadAll();

    // Real-time Firestore listeners keep all admin tabs & stats synced LIVE without refresh.
    const unsubAll = subscribeToAdminCollections({
      onProducts: (liveProducts) => {
        setProducts(liveProducts);
        setFirestoreError("");
      },
      onRawCategories: (raw) => {
        setRawCategories(raw);
        setFirestoreError("");
      },
      onUsersRaw: (raw) => {
        setUsersRaw(raw);
        setFirestoreError("");
      },
      onAppsRaw: (raw) => {
        setAppsRaw(raw);
        setFirestoreError("");
      },
      onOrders: (liveOrders) => {
        setOrders(liveOrders);
        setFirestoreError("");
      },
      onError: (label, err) => {
        console.error(`Firestore ${label} listener error:`, err);
        setFirestoreError(
          `Firestore read error on "${label}": ${err.message}. Check your Firestore rules and admin claim.`
        );
      },
    });

    return () => {
      unsubAll();
    };
  }, [isAdmin]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setSigningIn(false);
    }
  };

  const openCreateProduct = () => {
    setEditingProduct(null);
    setProductForm({
      name: "",
      sku: "",
      categoryId: categories[0]?.id || "purifiers",
      description: "",
      retailPrice: "",
      wholesalePrice: "",
      stock: "0",
      active: true,
      imageDataUri: "",
    });
    setProductModalOpen(true);
  };

  const openEditProduct = (product: Product) => {
    setEditingProduct(product);
    setProductForm({
      name: product.name,
      sku: product.sku,
      categoryId: product.categoryId,
      description: product.description,
      retailPrice: String(product.retailPrice),
      wholesalePrice: String(product.wholesalePrice),
      stock: String(product.stock),
      active: product.active,
      imageDataUri: "",
    });
    setProductModalOpen(true);
  };

  const readFileAsDataUri = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Could not read selected image file."));
      reader.readAsDataURL(file);
    });

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProduct(true);
    try {
      const basePayload = {
        name: productForm.name.trim(),
        sku: productForm.sku.trim(),
        categoryId: productForm.categoryId,
        description: productForm.description.trim(),
        retailPrice: Number(productForm.retailPrice),
        wholesalePrice: Number(productForm.wholesalePrice),
        stock: Number(productForm.stock),
        active: productForm.active,
      };

      if (editingProduct) {
        let usedApi = false;
        if (isApiConfigured()) {
          try {
            await adminRequest(`/api/admin/products/${editingProduct.id}`, {
              method: "PATCH",
              body: basePayload,
            });
            if (productForm.imageDataUri) {
              await adminRequest(`/api/admin/products/${editingProduct.id}/image`, {
                method: "POST",
                body: { imageDataUri: productForm.imageDataUri },
              });
            }
            usedApi = true;
          } catch (err) {
            if (!isApiUnreachableError(err)) throw err;
          }
        }
        if (!usedApi) {
          await fsUpdateProduct(editingProduct.id, basePayload);
          if (productForm.imageDataUri) {
            flash(
              "error",
              "Product details saved to Firestore. Start the backend server to upload images to Cloudinary."
            );
          } else {
            flash("success", "Product updated successfully.");
          }
        } else {
          flash("success", "Product updated successfully.");
        }
      } else {
        let usedApi = false;
        if (isApiConfigured()) {
          try {
            await adminRequest("/api/admin/products", {
              method: "POST",
              body: {
                ...basePayload,
                ...(productForm.imageDataUri ? { imageDataUri: productForm.imageDataUri } : {}),
              },
            });
            usedApi = true;
          } catch (err) {
            if (!isApiUnreachableError(err)) throw err;
          }
        }
        if (!usedApi) {
          await fsCreateProduct(basePayload);
          if (productForm.imageDataUri) {
            flash(
              "error",
              "Product created in Firestore. Start the backend server to upload images to Cloudinary."
            );
          } else {
            flash("success", "Product created successfully.");
          }
        } else {
          flash("success", "Product created successfully.");
        }
      }

      setProductModalOpen(false);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Failed to save product.");
    } finally {
      setSavingProduct(false);
    }
  };

  const handleToggleProduct = async (product: Product) => {
    try {
      let usedApi = false;
      if (isApiConfigured()) {
        try {
          await adminRequest(`/api/admin/products/${product.id}/status`, {
            method: "PATCH",
            body: { active: !product.active },
          });
          usedApi = true;
        } catch (err) {
          if (!isApiUnreachableError(err)) throw err;
        }
      }
      if (!usedApi) {
        await fsToggleProductStatus(product.id, !product.active);
      }
      flash("success", `${product.name} ${!product.active ? "activated" : "deactivated"}.`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Failed to update status.");
    }
  };

  const handleQuickImageUpload = async (productId: string, file: File) => {
    if (!isApiConfigured()) {
      flash(
        "error",
        "Image uploads to Cloudinary require the backend API (set VITE_API_URL)."
      );
      return;
    }
    setUploadingImageFor(productId);
    try {
      const dataUri = await readFileAsDataUri(file);
      await adminRequest(`/api/admin/products/${productId}/image`, {
        method: "POST",
        body: { imageDataUri: dataUri },
      });
      flash("success", "Product image uploaded to Cloudinary.");
    } catch (err) {
      flash(
        "error",
        isApiUnreachableError(err)
          ? "Backend server is unreachable. Start the backend API to upload images to Cloudinary."
          : err instanceof Error
          ? err.message
          : "Image upload failed."
      );
    } finally {
      setUploadingImageFor(null);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catForm.name.trim()) return;
    setSavingCat(true);
    try {
      let usedApi = false;
      if (isApiConfigured()) {
        try {
          await adminRequest("/api/admin/categories", {
            method: "POST",
            body: { name: catForm.name.trim(), description: catForm.description.trim() },
          });
          usedApi = true;
        } catch (err) {
          if (!isApiUnreachableError(err)) throw err;
        }
      }
      if (!usedApi) {
        await fsCreateCategory(catForm.name.trim(), catForm.description.trim());
      }
      setCatForm({ name: "", description: "" });
      flash("success", "Category created.");
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Failed to create category.");
    } finally {
      setSavingCat(false);
    }
  };

  const handleToggleCategory = async (cat: Category) => {
    try {
      let usedApi = false;
      if (isApiConfigured()) {
        try {
          await adminRequest(`/api/admin/categories/${cat.id}`, {
            method: "PATCH",
            body: { active: !cat.active },
          });
          usedApi = true;
        } catch (err) {
          if (!isApiUnreachableError(err)) throw err;
        }
      }
      if (!usedApi) {
        await fsToggleCategory(cat.id, !cat.active);
      }
      flash("success", `Category ${cat.name} updated.`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Failed to update category.");
    }
  };

  const handleDealerDecision = async (
    dealer: DealerRecord,
    status: "approved" | "rejected"
  ) => {
    let reviewNote = "";
    if (status === "rejected") {
      reviewNote = window.prompt("Optional rejection reason for dealer:") || "";
    }
    try {
      let usedApi = false;
      if (isApiConfigured()) {
        try {
          await adminRequest(`/api/admin/dealers/${dealer.userId}/status`, {
            method: "PATCH",
            body: { status, reviewNote },
          });
          usedApi = true;
        } catch (err) {
          if (!isApiUnreachableError(err)) throw err;
        }
      }
      if (!usedApi) {
        await fsUpdateDealerStatus(dealer.userId, status, reviewNote);
      }
      flash("success", `Dealer ${dealer.ownerName} marked as ${status}.`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Failed to update dealer.");
    }
  };

  const handleOrderStatus = async (orderId: string, orderStatus: string) => {
    try {
      let usedApi = false;
      if (isApiConfigured()) {
        try {
          await adminRequest(`/api/admin/orders/${orderId}/status`, {
            method: "PATCH",
            body: { orderStatus },
          });
          usedApi = true;
        } catch (err) {
          if (!isApiUnreachableError(err)) throw err;
        }
      }
      if (!usedApi) {
        await fsUpdateOrderStatus(orderId, orderStatus);
      }
      flash("success", `Order updated to ${orderStatus}.`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Failed to update order status.");
    }
  };

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = productCategoryFilter === "all" || p.categoryId === productCategoryFilter;
      const searchOk =
        !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [products, productSearch, productCategoryFilter]);

  const filteredDealers = useMemo(
    () =>
      dealers.filter((d) => dealerFilter === "all" || d.status === dealerFilter),
    [dealers, dealerFilter]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter(
      (u) =>
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const pendingDealersCount = dealers.filter((d) => d.status === "pending").length;

  if (!authReady) {
    return (
      <div className="login-shell">
        <p className="muted">Checking admin session…</p>
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <div className="login-shell">
        <div className="login-card">
          <div className="login-brand">💧 AquaFlow</div>
          <h1>Admin Control Panel</h1>
          <p className="login-subtitle">
            Sign in with an administrator account to manage catalog, dealers, and orders.
          </p>

          {authError && <div className="alert alert-error">{authError}</div>}

          {!user ? (
            <form onSubmit={handleLogin}>
              <div className="field">
                <label>Admin Email</label>
                <input
                  className="input"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@aquaflow.com"
                />
              </div>
              <div className="field">
                <label>Password</label>
                <input
                  className="input"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: "100%", padding: 12 }}
                disabled={signingIn}
              >
                {signingIn ? "Signing in…" : "Sign In to Admin"}
              </button>
            </form>
          ) : (
            <button
              className="btn btn-outline"
              style={{ width: "100%" }}
              onClick={() => signOut(auth)}
            >
              Sign Out ({user.email})
            </button>
          )}
        </div>
        <div className="app-watermark">AquaFlow · Built by MUKESH-T</div>
      </div>
    );
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="sidebar-brand">
          💧 AquaFlow
          <span>Admin Console</span>
        </div>

        <nav className="nav-list">
          <button
            className={`nav-btn ${tab === "dashboard" ? "active" : ""}`}
            onClick={() => setTab("dashboard")}
          >
            Dashboard
          </button>
          <button
            className={`nav-btn ${tab === "products" ? "active" : ""}`}
            onClick={() => setTab("products")}
          >
            Products
            <span>{products.length}</span>
          </button>
          <button
            className={`nav-btn ${tab === "categories" ? "active" : ""}`}
            onClick={() => setTab("categories")}
          >
            Categories
          </button>
          <button
            className={`nav-btn ${tab === "dealers" ? "active" : ""}`}
            onClick={() => setTab("dealers")}
          >
            Dealer Approvals
            {pendingDealersCount > 0 && (
              <span className="nav-badge">{pendingDealersCount}</span>
            )}
          </button>
          <button
            className={`nav-btn ${tab === "orders" ? "active" : ""}`}
            onClick={() => setTab("orders")}
          >
            Orders (Live)
          </button>
          <button
            className={`nav-btn ${tab === "users" ? "active" : ""}`}
            onClick={() => setTab("users")}
          >
            Users
          </button>
        </nav>

        <div className="sidebar-footer">
          <div>{user.email}</div>
          <button onClick={() => signOut(auth)}>Sign Out</button>
          <div className="watermark-credit">AquaFlow · © 2026 MUKESH-T</div>
        </div>
      </aside>

      <main className="main">
        {firestoreError && (
          <div className="alert alert-error">{firestoreError}</div>
        )}
        {message && (
          <div className={`alert ${message.type === "success" ? "alert-success" : "alert-error"}`}>
            {message.text}
          </div>
        )}

        {tab === "dashboard" && (
          <>
            <div className="page-header">
              <div>
                <h2>Dashboard Overview</h2>
                <p>Live store metrics synced with Firestore and AquaFlow API</p>
              </div>
              <div className="actions-row" style={{ alignItems: "center" }}>
                <span className="badge badge-success">
                  {syncMode === "api"
                    ? "● Live Sync · API + Firestore"
                    : syncMode === "firestore"
                    ? "● Live Sync · Firestore"
                    : "Syncing…"}
                </span>
                <button className="btn btn-outline" onClick={loadAll} disabled={loadingData}>
                  {loadingData ? "Refreshing…" : "Refresh Data"}
                </button>
              </div>
            </div>

            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-label">Total Products</div>
                <div className="stat-value">{stats?.products.total ?? products.length}</div>
                <div className="stat-meta">
                  {stats?.products.active ?? 0} active · {stats?.products.lowStock ?? 0} low stock
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Total Orders</div>
                <div className="stat-value">{orders.length}</div>
                <div className="stat-meta">
                  {stats?.orders.paid ?? 0} paid · {stats?.orders.pendingFulfillment ?? 0} to fulfill
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Verified Revenue</div>
                <div className="stat-value">
                  {formatCurrency(stats?.orders.totalRevenue ?? 0)}
                </div>
                <div className="stat-meta">Razorpay verified orders</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Pending Dealers</div>
                <div className="stat-value">{pendingDealersCount}</div>
                <div className="stat-meta">
                  {stats?.users.approvedDealers ?? 0} approved dealers
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Registered Users</div>
                <div className="stat-value">{stats?.users.total ?? users.length}</div>
                <div className="stat-meta">
                  {stats?.users.customers ?? 0} customers
                </div>
              </div>
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>Recent Orders</h3>
              {orders.length === 0 ? (
                <p className="muted">No orders placed yet.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Order ID</th>
                        <th>Customer</th>
                        <th>Type</th>
                        <th>Amount</th>
                        <th>Payment</th>
                        <th>Status</th>
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.slice(0, 6).map((o) => (
                        <tr key={o.orderId}>
                          <td><strong>#{o.orderId.slice(0, 8).toUpperCase()}</strong></td>
                          <td>{o.customerName || o.customerEmail}</td>
                          <td><span className="badge badge-info">{o.customerType}</span></td>
                          <td><strong>{formatCurrency(o.totalAmount)}</strong></td>
                          <td><span className={badgeClass(o.paymentStatus)}>{o.paymentStatus}</span></td>
                          <td><span className={badgeClass(o.orderStatus)}>{o.orderStatus.replace(/_/g, " ")}</span></td>
                          <td className="muted">{formatDate(o.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {tab === "products" && (
          <>
            <div className="page-header">
              <div>
                <h2>Product Catalog</h2>
                <p>Add, edit, toggle status, update stock/prices, and manage Cloudinary images</p>
              </div>
              <button className="btn btn-primary" onClick={openCreateProduct}>
                + Add Product
              </button>
            </div>

            <div className="card">
              <div className="toolbar">
                <input
                  className="input"
                  placeholder="Search by name or SKU…"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                />
                <select
                  className="select"
                  value={productCategoryFilter}
                  onChange={(e) => setProductCategoryFilter(e.target.value)}
                >
                  <option value="all">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <span className="muted">{filteredProducts.length} items</span>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Image</th>
                      <th>Product</th>
                      <th>Category</th>
                      <th>Retail</th>
                      <th>Wholesale</th>
                      <th>Stock</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.map((p) => (
                      <tr key={p.id}>
                        <td>
                          {p.imageUrl ? (
                            <img
                              src={optimizeCloudinaryUrl(p.imageUrl, 120)}
                              alt={p.name}
                              className="product-thumb"
                            />
                          ) : (
                            <div className="thumb-placeholder">💧</div>
                          )}
                        </td>
                        <td>
                          <strong>{p.name}</strong>
                          <div className="muted">{p.sku}</div>
                        </td>
                        <td>{p.categoryId}</td>
                        <td>{formatCurrency(p.retailPrice)}</td>
                        <td>{formatCurrency(p.wholesalePrice)}</td>
                        <td>
                          <span
                            className={
                              p.stock <= 0
                                ? "badge badge-danger"
                                : p.stock <= 10
                                ? "badge badge-warning"
                                : "badge badge-success"
                            }
                          >
                            {p.stock}
                          </span>
                        </td>
                        <td>
                          <span className={badgeClass(p.active ? "active" : "inactive")}>
                            {p.active ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td>
                          <div className="actions-row">
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => openEditProduct(p)}
                            >
                              Edit
                            </button>
                            <label className="btn btn-outline btn-sm">
                              {uploadingImageFor === p.id ? "Uploading…" : "Image"}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                hidden
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) handleQuickImageUpload(p.id, file);
                                  e.target.value = "";
                                }}
                              />
                            </label>
                            <button
                              className={`btn btn-sm ${p.active ? "btn-danger" : "btn-success"}`}
                              onClick={() => handleToggleProduct(p)}
                            >
                              {p.active ? "Disable" : "Enable"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === "categories" && (
          <>
            <div className="page-header">
              <div>
                <h2>Categories</h2>
                <p>Organize AquaFlow products into browsing categories</p>
              </div>
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>Add New Category</h3>
              <form onSubmit={handleCreateCategory} className="toolbar">
                <input
                  className="input"
                  placeholder="Category name"
                  required
                  value={catForm.name}
                  onChange={(e) => setCatForm((s) => ({ ...s, name: e.target.value }))}
                />
                <input
                  className="input"
                  style={{ minWidth: 260 }}
                  placeholder="Short description (optional)"
                  value={catForm.description}
                  onChange={(e) => setCatForm((s) => ({ ...s, description: e.target.value }))}
                />
                <button className="btn btn-primary" type="submit" disabled={savingCat}>
                  {savingCat ? "Adding…" : "Add Category"}
                </button>
              </form>
            </div>

            <div className="card">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Name</th>
                      <th>Description</th>
                      <th>Products</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((c) => (
                      <tr key={c.id}>
                        <td><code>{c.id}</code></td>
                        <td><strong>{c.name}</strong></td>
                        <td className="muted">{c.description || "—"}</td>
                        <td>{c.productCount ?? 0}</td>
                        <td>
                          <span className={badgeClass(c.active ? "active" : "inactive")}>
                            {c.active ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td>
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleToggleCategory(c)}
                          >
                            {c.active ? "Deactivate" : "Activate"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === "dealers" && (
          <>
            <div className="page-header">
              <div>
                <h2>Dealer Applications & Approvals</h2>
                <p>Approve or reject wholesale dealers — changes sync instantly with mobile app</p>
              </div>
            </div>

            <div className="card">
              <div className="toolbar">
                {(["all", "pending", "approved", "rejected"] as const).map((status) => (
                  <button
                    key={status}
                    className={`btn btn-sm ${dealerFilter === status ? "btn-primary" : "btn-ghost"}`}
                    onClick={() => setDealerFilter(status)}
                  >
                    {status.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Dealer</th>
                      <th>Business</th>
                      <th>Contact</th>
                      <th>Status</th>
                      <th>Applied</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDealers.map((d) => (
                      <tr key={d.userId}>
                        <td>
                          <strong>{d.ownerName}</strong>
                          <div className="muted">{d.email}</div>
                        </td>
                        <td>
                          <strong>{d.businessName || "—"}</strong>
                          <div className="muted">{d.businessAddress}</div>
                          {d.gstNumber && <div className="muted">GST: {d.gstNumber}</div>}
                        </td>
                        <td>{d.phone || "—"}</td>
                        <td>
                          <span className={badgeClass(d.status)}>{d.status}</span>
                          {d.reviewNote && <div className="muted">{d.reviewNote}</div>}
                        </td>
                        <td className="muted">{formatDate(d.createdAt)}</td>
                        <td>
                          <div className="actions-row">
                            {d.status !== "approved" && (
                              <button
                                className="btn btn-success btn-sm"
                                onClick={() => handleDealerDecision(d, "approved")}
                              >
                                Approve
                              </button>
                            )}
                            {d.status !== "rejected" && (
                              <button
                                className="btn btn-danger btn-sm"
                                onClick={() => handleDealerDecision(d, "rejected")}
                              >
                                Reject
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === "orders" && (
          <>
            <div className="page-header">
              <div>
                <h2>Orders Management</h2>
                <p>Real-time Firestore listener — new orders appear automatically without refresh</p>
              </div>
              <span className="badge badge-success">● Live Sync Active</span>
            </div>

            <div className="card">
              {orders.length === 0 ? (
                <p className="muted">No orders yet. Orders placed from the mobile app appear here live.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Order ID</th>
                        <th>Customer</th>
                        <th>Items</th>
                        <th>Total</th>
                        <th>Payment</th>
                        <th>Order Status</th>
                        <th>Update Status</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((o) => (
                        <tr key={o.orderId}>
                          <td>
                            <strong>#{o.orderId.slice(0, 8).toUpperCase()}</strong>
                            <div className="muted">{formatDate(o.createdAt)}</div>
                          </td>
                          <td>
                            <strong>{o.customerName || "—"}</strong>
                            <div className="muted">{o.customerEmail}</div>
                            <span className="badge badge-info">{o.customerType}</span>
                          </td>
                          <td>{o.items.reduce((s, i) => s + i.quantity, 0)}</td>
                          <td><strong>{formatCurrency(o.totalAmount)}</strong></td>
                          <td><span className={badgeClass(o.paymentStatus)}>{o.paymentStatus}</span></td>
                          <td>
                            <span className={badgeClass(o.orderStatus)}>
                              {o.orderStatus.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td>
                            <select
                              className="select"
                              value={o.orderStatus}
                              onChange={(e) => handleOrderStatus(o.orderId, e.target.value)}
                            >
                              <option value={o.orderStatus}>
                                {o.orderStatus.replace(/_/g, " ")}
                              </option>
                              {o.orderStatus === "confirmed" && (
                                <>
                                  <option value="processing">processing</option>
                                  <option value="shipped">shipped</option>
                                  <option value="cancelled">cancelled</option>
                                </>
                              )}
                              {o.orderStatus === "processing" && (
                                <>
                                  <option value="shipped">shipped</option>
                                  <option value="delivered">delivered</option>
                                  <option value="cancelled">cancelled</option>
                                </>
                              )}
                              {o.orderStatus === "shipped" && (
                                <option value="delivered">delivered</option>
                              )}
                              {o.orderStatus === "payment_pending" && (
                                <option value="cancelled">cancelled</option>
                              )}
                            </select>
                          </td>
                          <td>
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => setSelectedOrder(o)}
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {tab === "users" && (
          <>
            <div className="page-header">
              <div>
                <h2>Registered Users</h2>
                <p>Customers, dealers, and administrator accounts</p>
              </div>
            </div>

            <div className="card">
              <div className="toolbar">
                <input
                  className="input"
                  placeholder="Search name, email, or role…"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Phone</th>
                      <th>Role</th>
                      <th>Dealer Status</th>
                      <th>Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => (
                      <tr key={u.uid}>
                        <td><strong>{u.name || "—"}</strong></td>
                        <td>{u.email}</td>
                        <td>{u.phone || "—"}</td>
                        <td><span className={badgeClass(u.role)}>{u.role}</span></td>
                        <td>
                          {u.dealerStatus ? (
                            <span className={badgeClass(u.dealerStatus)}>{u.dealerStatus}</span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td className="muted">{formatDate(u.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </main>

      {productModalOpen && (
        <div className="modal-overlay" onClick={() => setProductModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editingProduct ? "Edit Product" : "Add New Product"}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setProductModalOpen(false)}>
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveProduct}>
              <div className="field">
                <label>Product Name *</label>
                <input
                  className="input"
                  required
                  value={productForm.name}
                  onChange={(e) => setProductForm((s) => ({ ...s, name: e.target.value }))}
                />
              </div>

              <div className="form-grid">
                <div className="field">
                  <label>SKU *</label>
                  <input
                    className="input"
                    required
                    value={productForm.sku}
                    onChange={(e) => setProductForm((s) => ({ ...s, sku: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Category *</label>
                  <select
                    className="select"
                    value={productForm.categoryId}
                    onChange={(e) => setProductForm((s) => ({ ...s, categoryId: e.target.value }))}
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label>Retail Price (₹) *</label>
                  <input
                    className="input"
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={productForm.retailPrice}
                    onChange={(e) => setProductForm((s) => ({ ...s, retailPrice: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Wholesale Price (₹) *</label>
                  <input
                    className="input"
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={productForm.wholesalePrice}
                    onChange={(e) =>
                      setProductForm((s) => ({ ...s, wholesalePrice: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label>Stock Quantity *</label>
                  <input
                    className="input"
                    type="number"
                    min="0"
                    required
                    value={productForm.stock}
                    onChange={(e) => setProductForm((s) => ({ ...s, stock: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Status</label>
                  <select
                    className="select"
                    value={productForm.active ? "active" : "inactive"}
                    onChange={(e) =>
                      setProductForm((s) => ({ ...s, active: e.target.value === "active" }))
                    }
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label>Description</label>
                <textarea
                  className="textarea"
                  value={productForm.description}
                  onChange={(e) => setProductForm((s) => ({ ...s, description: e.target.value }))}
                />
              </div>

              <div className="field">
                <label>Product Image (JPEG/PNG/WebP, max 5 MB → Cloudinary)</label>
                <input
                  className="input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const dataUri = await readFileAsDataUri(file);
                      setProductForm((s) => ({ ...s, imageDataUri: dataUri }));
                    }
                  }}
                />
              </div>

              <div className="actions-row" style={{ justifyContent: "flex-end", marginTop: 18 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setProductModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingProduct}>
                  {savingProduct ? "Saving…" : editingProduct ? "Save Changes" : "Create Product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedOrder && (
        <div className="modal-overlay" onClick={() => setSelectedOrder(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Order #{selectedOrder.orderId.slice(0, 8).toUpperCase()}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setSelectedOrder(null)}>
                ✕
              </button>
            </div>
            <p className="muted">Order ID: {selectedOrder.orderId}</p>
            <p><strong>Customer:</strong> {selectedOrder.customerName} ({selectedOrder.customerEmail})</p>
            <p><strong>Phone:</strong> {selectedOrder.customerPhone || "—"}</p>
            <p><strong>Address:</strong> {selectedOrder.deliveryAddress}</p>
            <p><strong>Razorpay Order ID:</strong> {selectedOrder.razorpayOrderId || "—"}</p>
            <p><strong>Razorpay Payment ID:</strong> {selectedOrder.razorpayPaymentId || "—"}</p>
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Unit</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {selectedOrder.items.map((item) => (
                  <tr key={item.productId}>
                    <td>{item.name}</td>
                    <td>{item.quantity}</td>
                    <td>{formatCurrency(item.unitPrice)}</td>
                    <td>{formatCurrency(item.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ textAlign: "right", fontSize: 18, marginTop: 14 }}>
              <strong>Total: {formatCurrency(selectedOrder.totalAmount)}</strong>
            </p>
          </div>
        </div>
      )}

      <div className="app-watermark">AquaFlow · Built by MUKESH-T</div>
    </div>
  );
}

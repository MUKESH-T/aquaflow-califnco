export interface DashboardStats {
  products: {
    total: number;
    active: number;
    lowStock: number;
    outOfStock: number;
  };
  categories: { total: number };
  users: {
    total: number;
    customers: number;
    approvedDealers: number;
    pendingDealers: number;
  };
  dealerApplications: {
    total: number;
    pending: number;
  };
  orders: {
    total: number;
    paid: number;
    pendingFulfillment: number;
    totalRevenue: number;
  };
  recentOrders: Array<{
    orderId: string;
    customerName: string;
    customerType: string;
    totalAmount: number;
    paymentStatus: string;
    orderStatus: string;
    createdAt: string | null;
  }>;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  categoryId: string;
  description: string;
  retailPrice: number;
  wholesalePrice: number;
  stock: number;
  imageUrl: string;
  imagePublicId?: string | null;
  active: boolean;
  updatedAt?: string | null;
}

export interface Category {
  id: string;
  name: string;
  description: string;
  active: boolean;
  productCount?: number;
}

export interface DealerRecord {
  userId: string;
  ownerName: string;
  email: string;
  phone: string;
  businessName: string;
  businessAddress: string;
  gstNumber: string;
  status: "pending" | "approved" | "rejected";
  reviewNote: string;
  createdAt: string | null;
  reviewedAt: string | null;
}

export interface UserRecord {
  uid: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  dealerStatus: string | null;
  createdAt: string | null;
}

export interface OrderRecord {
  orderId: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerType: string;
  items: Array<{
    productId: string;
    name: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }>;
  subtotal: number;
  totalAmount: number;
  currency: string;
  deliveryAddress: string;
  paymentStatus: string;
  orderStatus: string;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  createdAt: string | null;
}

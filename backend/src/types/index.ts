export type UserRole = "customer" | "dealer" | "admin";
export type DealerStatus = "pending" | "approved" | "rejected" | null;
export type PaymentStatus = "pending" | "paid" | "failed" | "cancelled";
export type OrderStatus =
  | "payment_pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "payment_failed";

export interface SavedAddress {
  fullName?: string;
  phone?: string;
  addressLine?: string;
  city?: string;
  state?: string;
  pincode?: string;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  dealerStatus: DealerStatus;
  address?: SavedAddress | null;
  businessName?: string;
  businessAddress?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductRecord {
  id: string;
  name: string;
  sku: string;
  categoryId: string;
  description: string;
  retailPrice: number;
  wholesalePrice?: number;
  stock: number;
  imageUrl: string;
  imagePublicId?: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CategoryRecord {
  id: string;
  name: string;
  active: boolean;
  description?: string;
  sortOrder?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderItem {
  productId: string;
  name: string;
  sku: string;
  imageUrl: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface OrderRecord {
  orderId: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerType: "customer" | "dealer";
  items: OrderItem[];
  subtotal: number;
  totalAmount: number;
  currency: string;
  deliveryAddress: string;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  failureReason?: string | null;
  paidAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DealerApplication {
  id: string;
  userId: string;
  ownerName: string;
  email: string;
  phone: string;
  businessName: string;
  businessAddress: string;
  gstNumber?: string;
  status: "pending" | "approved" | "rejected";
  reviewNote?: string;
  reviewedAt?: unknown;
  reviewedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

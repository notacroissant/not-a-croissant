// ── Domain types (mirror the Firestore data model in HANDOFF.md) ──

export type ProductUnit = "dozen" | "unit";

export interface Product {
  id: string; // 'cf' | 'cz' | 'dl' | 'jq'
  slug: string;
  emoji: string;
  nameEs: string;
  nameEn: string;
  sub: string; // price description shown under the name
  priceCents: number; // price per `unit`
  unit: ProductUnit;
  /** How many dozens one qty-unit represents (dozen=1, single unit=1/12). Used for the obrador batch count. */
  dozenFactor: number;
  active: boolean;
  sortOrder: number;
}

export type Fulfillment = "pickup" | "delivery";

export type PaymentMethod = "card" | "apple" | "google" | "venmo";

export type PaymentStatus = "pending" | "paid" | "refunded" | "failed";

/** 0 received → 1 baking → 2 ready → 3 delivered */
export type OrderStatus = 0 | 1 | 2 | 3;

export interface OrderItem {
  productId: string;
  name: string;
  emoji: string;
  unit: ProductUnit;
  qty: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface Order {
  id: string;
  orderNum: string; // e.g. "#0042"
  userId: string;
  customerName: string;
  customerEmail: string;
  items: OrderItem[];
  status: OrderStatus;
  fulfillment: Fulfillment;
  pickupDate: string | null; // ISO date (yyyy-mm-dd)
  totalCents: number;
  dozens: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  stripePaymentIntentId: string | null;
  notes: string | null;
  createdAt: number; // epoch ms
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  phone: string | null;
  defaultPickup: string | null;
  notifyBatches: boolean;
  role: "customer" | "admin";
  createdAt: number;
}

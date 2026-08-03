import type { Product, ProductUnit, OrderStatus, Fulfillment } from "./types";
import type { Locale } from "./i18n";

/**
 * Canonical catalog (source of truth = the prototype `Portal Cliente.dc.html`).
 * Prices in cents. Used to seed Firestore `products` and as a client-side fallback.
 * Server-side order totals are ALWAYS recomputed from these prices — never trusted
 * from the client.
 */
export const CATALOG: Product[] = [
  {
    id: "cf",
    slug: "clasicas-fresh",
    emoji: "🥐",
    nameEs: "Clásicas fresh",
    nameEn: "Classic fresh",
    sub: "$25 / docena",
    priceCents: 2500,
    unit: "dozen",
    dozenFactor: 1,
    active: true,
    sortOrder: 0,
  },
  {
    id: "cz",
    slug: "clasicas-frozen",
    emoji: "❄️",
    nameEs: "Clásicas frozen",
    nameEn: "Classic frozen",
    sub: "$20 / docena",
    priceCents: 2000,
    unit: "dozen",
    dozenFactor: 1,
    active: true,
    sortOrder: 1,
  },
  {
    id: "dl",
    slug: "rellenas-dulce-de-leche",
    emoji: "🍫",
    nameEs: "Rellenas dulce de leche",
    nameEn: "Dulce de leche filled",
    sub: "$4 / unidad · $42 docena",
    priceCents: 400,
    dozenPriceCents: 4200,
    unit: "unit",
    dozenFactor: 1 / 12,
    active: true,
    sortOrder: 2,
  },
  {
    id: "jq",
    slug: "rellenas-jamon-queso",
    emoji: "🧀",
    nameEs: "Rellenas jamón & queso",
    nameEn: "Ham & cheese filled",
    sub: "$4 / unidad · $42 docena",
    priceCents: 400,
    dozenPriceCents: 4200,
    unit: "unit",
    dozenFactor: 1 / 12,
    active: true,
    sortOrder: 3,
  },
];

/**
 * Line total for `qty` of a product, honoring the optional per-dozen price on
 * unit products: full dozens at dozenPriceCents, the remainder at unit price.
 * (e.g. 14 rellenas = 1×$42 + 2×$4.) Single source of truth for pricing —
 * used by the cart, checkout, order APIs and the subscription cron.
 */
export function lineTotalCents(p: Product, qty: number): number {
  const dz =
    p.unit === "unit" && typeof p.dozenPriceCents === "number" && p.dozenPriceCents > 0
      ? p.dozenPriceCents
      : null;
  if (!dz || qty < 12) return p.priceCents * qty;
  return Math.floor(qty / 12) * dz + (qty % 12) * p.priceCents;
}

export const CATALOG_BY_ID: Record<string, Product> = Object.fromEntries(
  CATALOG.map((p) => [p.id, p])
);

/** Generic status labels, index = status (0..4). */
export const STATUS_LABELS = ["Recibido", "Horneando", "Listo", "En camino", "Entregado"] as const;

/**
 * Editorial note the customer sees, per status. Depends on fulfillment for the
 * "ready" step and, at status 0, on whether the order is actually paid — so a
 * reserved-but-unpaid order never claims "Pago confirmado".
 */
export function statusNote(status: OrderStatus, fulfillment: Fulfillment, paid = false, locale: Locale = "es"): string {
  const en = locale === "en";
  switch (status) {
    case 0:
      if (paid) return en ? "Payment confirmed — heading to the bakery soon" : "Pago confirmado — entra al obrador pronto";
      return en ? "Order received — we'll confirm the details" : "Pedido recibido — te confirmamos los detalles";
    case 1:
      return en ? "In the oven · 72 hours, no shortcuts 🔥" : "En el horno · 72 horas, sin atajos 🔥";
    case 2:
      if (fulfillment === "delivery") return en ? "Ready! Heading out for delivery soon 🚗" : "¡Lista! Sale a reparto en breve 🚗";
      return en ? "Ready! We'll see you at pickup 📍" : "¡Lista! Te esperamos en el pickup 📍";
    case 3:
      return en ? "On its way to your door 🚗" : "En camino a tu puerta 🚗";
    default:
      return "";
  }
}

/**
 * The customer-facing progress steps, which differ by fulfillment.
 * Pickup skips "En camino" (status 3): ready → picked up.
 */
export function customerSteps(fulfillment: Fulfillment, locale: Locale = "es"): { label: string; status: OrderStatus }[] {
  const L = locale === "en"
    ? { received: "Received", baking: "Baking", ready: "Ready", enroute: "On the way", delivered: "Delivered", pickedup: "Picked up" }
    : { received: "Recibido", baking: "Horneando", ready: "Listo", enroute: "En camino", delivered: "Entregado", pickedup: "Retirado" };
  if (fulfillment === "delivery") {
    return [
      { label: L.received, status: 0 },
      { label: L.baking, status: 1 },
      { label: L.ready, status: 2 },
      { label: L.enroute, status: 3 },
      { label: L.delivered, status: 4 },
    ];
  }
  return [
    { label: L.received, status: 0 },
    { label: L.baking, status: 1 },
    { label: L.ready, status: 2 },
    { label: L.pickedup, status: 4 },
  ];
}

/** Progress-bar fill (0–100%) for the current status within its fulfillment's steps. */
export function progressPercent(status: OrderStatus, fulfillment: Fulfillment): number {
  const steps = customerSteps(fulfillment);
  // Highest step whose status has been reached.
  let idx = 0;
  steps.forEach((s, i) => {
    if (status >= s.status) idx = i;
  });
  const raw = steps.length > 1 ? idx / (steps.length - 1) : 1;
  return status >= 4 ? 100 : Math.max(6, raw * 100);
}

/** Next status when the obrador/driver advances an order. Pickup skips 3. */
export function nextStatus(status: OrderStatus, fulfillment: Fulfillment): OrderStatus | null {
  if (status >= 4) return null;
  if (fulfillment === "pickup" && status === 2) return 4; // ready → picked up
  return (status + 1) as OrderStatus;
}

/** Button label for advancing an order (obrador + driver). */
export function statusActionLabel(status: OrderStatus, fulfillment: Fulfillment): string {
  if (status === 0) return "🔥 Empezar a hornear";
  if (status === 1) return "✓ Marcar como listo";
  if (status === 2) return fulfillment === "delivery" ? "🚗 Salió a reparto" : "📦 Marcar retirado";
  if (status === 3) return "✓ Marcar entregado";
  return "";
}

/** Minimum lead time for any order (order-ahead rule, not the baking process). */
export const MIN_LEAD_HOURS = 24;

// ── Firestore-backed catalog helpers (shared by server + client) ──────
// The code CATALOG above is the seed/fallback; the `products` collection can
// override those and add new products. These pure helpers merge a raw doc.

type DocData = Record<string, unknown>;

/** Layer admin-editable fields from a Firestore doc onto a code product. */
export function applyProductOverride(base: Product, data: DocData): Product {
  const out = { ...base };
  if (typeof data.priceCents === "number" && data.priceCents > 0) out.priceCents = Math.round(data.priceCents);
  if (typeof data.active === "boolean") out.active = data.active;
  if (typeof data.sub === "string" && data.sub.trim()) out.sub = data.sub.trim();
  if (typeof data.nameEs === "string" && data.nameEs.trim()) out.nameEs = data.nameEs.trim();
  if (typeof data.nameEn === "string" && data.nameEn.trim()) out.nameEn = data.nameEn.trim();
  if (typeof data.emoji === "string" && data.emoji.trim()) out.emoji = data.emoji.trim();
  if (typeof data.imageUrl === "string") out.imageUrl = data.imageUrl || null;
  if (typeof data.sortOrder === "number") out.sortOrder = data.sortOrder;
  if (typeof data.stock === "number" && data.stock >= 0) out.stock = Math.round(data.stock);
  else if (data.stock === null) out.stock = null;
  if (typeof data.dozenPriceCents === "number" && data.dozenPriceCents > 0) out.dozenPriceCents = Math.round(data.dozenPriceCents);
  else if (data.dozenPriceCents === null) out.dozenPriceCents = null;
  return out;
}

/** Build a full Product from a Firestore doc (a product NOT in the code catalog). Returns null if invalid. */
export function productFromDoc(id: string, data: DocData): Product | null {
  const nameEs = typeof data.nameEs === "string" ? data.nameEs.trim() : "";
  const priceCents = Math.round(Number(data.priceCents));
  const unit: ProductUnit | null = data.unit === "unit" ? "unit" : data.unit === "dozen" ? "dozen" : null;
  if (!nameEs || !Number.isFinite(priceCents) || priceCents <= 0 || !unit) return null;
  return {
    id,
    slug: typeof data.slug === "string" && data.slug ? data.slug : id,
    emoji: typeof data.emoji === "string" && data.emoji ? data.emoji : "🥐",
    nameEs,
    nameEn: typeof data.nameEn === "string" && data.nameEn ? data.nameEn : nameEs,
    sub: typeof data.sub === "string" ? data.sub : "",
    priceCents,
    unit,
    dozenFactor: typeof data.dozenFactor === "number" ? data.dozenFactor : unit === "dozen" ? 1 : 1 / 12,
    active: data.active !== false,
    sortOrder: typeof data.sortOrder === "number" ? data.sortOrder : 100,
    imageUrl: typeof data.imageUrl === "string" ? data.imageUrl || null : null,
    stock: typeof data.stock === "number" && data.stock >= 0 ? Math.round(data.stock) : null,
    dozenPriceCents: typeof data.dozenPriceCents === "number" && data.dozenPriceCents > 0 ? Math.round(data.dozenPriceCents) : null,
  };
}

/** Merge the code catalog with all Firestore product docs into an effective catalog map. */
export function buildCatalog(docs: Record<string, DocData>): Product[] {
  const byId: Record<string, Product> = {};
  for (const p of CATALOG) byId[p.id] = { ...p };
  for (const [id, data] of Object.entries(docs)) {
    if (byId[id]) byId[id] = applyProductOverride(byId[id], data);
    else {
      const prod = productFromDoc(id, data);
      if (prod) byId[id] = prod;
    }
  }
  return Object.values(byId).sort((a, b) => a.sortOrder - b.sortOrder);
}

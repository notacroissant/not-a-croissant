import type { Product, ProductUnit, OrderStatus, Fulfillment } from "./types";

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
    unit: "unit",
    dozenFactor: 1 / 12,
    active: true,
    sortOrder: 3,
  },
];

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
export function statusNote(status: OrderStatus, fulfillment: Fulfillment, paid = false): string {
  switch (status) {
    case 0:
      return paid
        ? "Pago confirmado — entra al obrador pronto"
        : "Pedido recibido — te confirmamos los detalles";
    case 1:
      return "En el horno · 72 horas, sin atajos 🔥";
    case 2:
      return fulfillment === "delivery"
        ? "¡Lista! Sale a reparto en breve 🚗"
        : "¡Lista! Te esperamos en el pickup 📍";
    case 3:
      return "En camino a tu puerta 🚗";
    default:
      return "";
  }
}

/**
 * The customer-facing progress steps, which differ by fulfillment.
 * Pickup skips "En camino" (status 3): ready → picked up.
 */
export function customerSteps(fulfillment: Fulfillment): { label: string; status: OrderStatus }[] {
  if (fulfillment === "delivery") {
    return [
      { label: "Recibido", status: 0 },
      { label: "Horneando", status: 1 },
      { label: "Listo", status: 2 },
      { label: "En camino", status: 3 },
      { label: "Entregado", status: 4 },
    ];
  }
  return [
    { label: "Recibido", status: 0 },
    { label: "Horneando", status: 1 },
    { label: "Listo", status: 2 },
    { label: "Retirado", status: 4 },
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
  if (typeof data.emoji === "string" && data.emoji.trim()) out.emoji = data.emoji.trim();
  if (typeof data.imageUrl === "string") out.imageUrl = data.imageUrl || null;
  if (typeof data.sortOrder === "number") out.sortOrder = data.sortOrder;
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

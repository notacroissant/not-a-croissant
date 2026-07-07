import type { Product, OrderStatus } from "./types";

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

/** Order status → labels/notes, matching the prototype exactly. */
export const STATUS_LABELS = ["Recibido", "Horneando", "Listo", "Entregado"] as const;

export const STATUS_NOTES = [
  "Pago confirmado — entra al obrador pronto",
  "En el horno · 72 horas, sin atajos 🔥",
  "¡Lista! Te esperamos en el pickup 📍",
  "",
] as const;

export function statusActionLabel(status: OrderStatus): string {
  return status === 0
    ? "🔥 Empezar a hornear"
    : status === 1
    ? "✓ Marcar como listo"
    : "📦 Marcar entregado";
}

export function progressWidth(status: OrderStatus): string {
  return (status === 0 ? 8 : status === 1 ? 50 : 100) + "%";
}

/** Minimum lead time for any order. */
export const MIN_LEAD_HOURS = 72;

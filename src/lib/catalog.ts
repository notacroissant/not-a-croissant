import type { Product, OrderStatus, Fulfillment } from "./types";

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

/** Editorial note the customer sees, per status. Depends on fulfillment for the "ready" step. */
export function statusNote(status: OrderStatus, fulfillment: Fulfillment): string {
  switch (status) {
    case 0:
      return "Pago confirmado — entra al obrador pronto";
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

/** Minimum lead time for any order. */
export const MIN_LEAD_HOURS = 72;

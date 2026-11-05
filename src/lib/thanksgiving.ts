import type { Coupon, OrderItem, Product } from "./types";

export const THANKSGIVING = {
  code: "NOTTHANKSGIVING2026",
  date: "2026-11-26",
  startsAt: Date.parse("2026-11-05T00:00:00-05:00"),
  // Existing ordering policy requires 24 hours before the start of the delivery day.
  endsAt: Date.parse("2026-11-25T00:00:00-05:00"),
  priceCents: 3500,
  regularCents: 4350,
} as const;

export function thanksgivingOpen(now: number = Date.now()): boolean {
  return now >= THANKSGIVING.startsAt && now < THANKSGIVING.endsAt;
}

export function thanksgivingCoupon(now: number = Date.now()): Coupon {
  return {
    code: THANKSGIVING.code, partner: "Thanksgiving 2026 · 6 clásicas + 6 dulce de leche · $35",
    type: "fixed", value: 850, active: true, startsAt: THANKSGIVING.startsAt,
    expiresAt: THANKSGIVING.endsAt, minCents: THANKSGIVING.regularCents,
    usageLimit: 0, usedCount: 0, createdAt: now, fulfillment: "delivery",
    freeShipping: false, requireAccount: false, firstPurchaseOnly: false,
    giftsFirstPurchaseOnly: false, perCustomerLimit: 0, maxDiscountCents: 0,
    discountProductIds: ["cf", "dl"], gifts: [],
  };
}

/** An edited coupon fails closed rather than advertising a different offer. */
export function thanksgivingContract(c: Coupon): boolean {
  const ids = c.discountProductIds ?? [];
  return c.code === THANKSGIVING.code && c.type === "fixed" && c.value === 850
    && c.fulfillment === "delivery" && !c.freeShipping && !c.requireAccount
    && !c.firstPurchaseOnly && !c.giftsFirstPurchaseOnly && !c.perCustomerLimit
    && !c.maxDiscountCents && !c.gifts?.length
    && ids.length === 2 && ids.includes("cf") && ids.includes("dl");
}

export function thanksgivingCatalogReady(catalog: Record<string, Product>): boolean {
  const cf = catalog.cf, dl = catalog.dl;
  return !!cf?.active && !!dl?.active && cf.unit === "dozen" && dl.unit === "unit"
    && cf.priceCents === 3000 && cf.halfDozenPriceCents === 1500
    && dl.priceCents === 475 && dl.dozenPriceCents === 5000
    && (cf.minQty ?? 0) <= 0.5 && (dl.minQty ?? 0) <= 6;
}

const filledTotal = (units: number) => Math.floor(units / 12) * 5000 + (units % 12) * 475;

/** Reprice complete pairs only; leave every remainder at its normal retail price.
 * Inputs must be the server's catalog-repriced lines, never browser totals.
 * The full source-price contract protects against later catalog edits.
 */
export function thanksgivingDiscount(items: OrderItem[]): number {
  const paid = items.filter(i => !i.promotionGift);
  const classics = paid.filter(i => i.productId === "cf");
  const filled = paid.filter(i => i.productId === "dl");
  if (classics.length !== 1 || filled.length !== 1) return 0;
  const cf = classics[0], dl = filled[0];
  if (cf.unit !== "dozen" || dl.unit !== "unit" || !Number.isFinite(cf.qty)
    || !Number.isSafeInteger(cf.qty * 2) || cf.qty < 0.5
    || !Number.isSafeInteger(dl.qty) || dl.qty < 6
    || cf.unitPriceCents !== 3000 || dl.unitPriceCents !== 475
    || cf.lineTotalCents !== cf.qty * 3000 || dl.lineTotalCents !== filledTotal(dl.qty)) return 0;
  const boxes = Math.min(cf.qty * 2, Math.floor(dl.qty / 6));
  const remainder = (cf.qty - boxes / 2) * 3000 + filledTotal(dl.qty - boxes * 6);
  const discounted = boxes * THANKSGIVING.priceCents + remainder;
  return Math.max(0, cf.lineTotalCents + dl.lineTotalCents - discounted);
}

export function thanksgivingOrderError(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = body as Record<string, unknown>;
  const code = typeof value.couponCode === "string" ? value.couponCode.trim().toUpperCase().replace(/\s+/g, "") : "";
  if (code !== THANKSGIVING.code) return null;
  if (value.fulfillment !== "delivery" || value.pickupDate !== THANKSGIVING.date) {
    return "La Thanksgiving Box es para delivery el 26 de noviembre de 2026. Selecciona esa fecha o retira la promoción para elegir otra entrega.";
  }
  return null;
}

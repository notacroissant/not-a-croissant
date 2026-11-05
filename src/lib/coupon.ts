import type { Coupon, CouponType, OrderItem, Product } from "./types";

/** Normalize a user-typed code to the doc id form (uppercase, no spaces). */
export function normalizeCode(raw: unknown): string {
  return String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40);
}

export const validCouponCode = (code: string) => /^[A-Z0-9_-]{3,40}$/.test(code);

export function couponStatus(c: Coupon, now = Date.now()): string {
  if (!c.active) return "Pausado";
  if (c.expiresAt && now >= c.expiresAt) return "Vencido";
  if (c.usageLimit > 0 && c.usedCount >= c.usageLimit) return "Agotado";
  if (c.startsAt && now < c.startsAt) return "Programado";
  return "Activo";
}

/** Date input in the shop's timezone, independent of the admin's device. */
export function couponDate(ms?: number | null): string {
  if (!ms) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

export function couponDateBoundary(day: string, end = false): number | null {
  if (!day) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN;
  const target = Date.parse(day + (end ? "T23:59:59.999Z" : "T00:00:00.000Z"));
  if (!Number.isFinite(target) || new Date(target).toISOString().slice(0, 10) !== day) return NaN;
  let result = target;
  for (let i = 0; i < 3; i++) {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "longOffset" }).formatToParts(result).find(p => p.type === "timeZoneName")!.value;
    const m = /GMT([+-])(\d{2}):(\d{2})/.exec(offset)!;
    const minutes = (Number(m[2]) * 60 + Number(m[3])) * (m[1] === "-" ? -1 : 1);
    result = target - minutes * 60_000;
  }
  return result;
}

/** One strict decoder for admin input and persisted bundles. Invalid bundles must fail closed. */
function readBundle(raw: unknown): Coupon["bundle"] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const b = raw as Record<string, unknown>;
  const productId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(id);
  if (!Number.isSafeInteger(b.priceCents) || Number(b.priceCents) <= 0 || Number(b.priceCents) > 100000
    || typeof b.deliveryDate !== "string" || !Number.isFinite(couponDateBoundary(b.deliveryDate))
    || !productId(b.classicProductId) || !Array.isArray(b.filledProductIds)
    || b.filledProductIds.length < 1 || b.filledProductIds.length > 10
    || !b.filledProductIds.every(productId) || new Set(b.filledProductIds).size !== b.filledProductIds.length
    || b.filledProductIds.includes(b.classicProductId)) return undefined;
  return { priceCents: Number(b.priceCents), deliveryDate: b.deliveryDate, classicProductId: b.classicProductId, filledProductIds: [...b.filledProductIds] };
}

/** Coerce a Firestore doc into a Coupon (with safe defaults). */
export function couponFromData(code: string, d: Record<string, unknown>): Coupon {
  const bundle = readBundle(d.bundle);
  const invalidBundle = d.bundle != null && !bundle;
  const type = (["percent", "fixed", "shipping", "none"] as CouponType[]).includes(d.type as CouponType)
    ? (d.type as CouponType)
    : "percent";
  return {
    code,
    partner: typeof d.partner === "string" ? d.partner.slice(0, 80) : "",
    startsAt: typeof d.startsAt === "number" ? d.startsAt : null,
    type,
    value: Number(d.value) || 0,
    active: d.active !== false && !invalidBundle,
    minCents: Number(d.minCents) || 0,
    expiresAt: typeof d.expiresAt === "number" ? d.expiresAt : null,
    usageLimit: Number(d.usageLimit) || 0,
    usedCount: Number(d.usedCount) || 0,
    createdAt: Number(d.createdAt) || 0,
    freeShipping: d.freeShipping === true,
    requireAccount: d.requireAccount === true,
    firstPurchaseOnly: d.firstPurchaseOnly === true,
    giftsFirstPurchaseOnly: d.giftsFirstPurchaseOnly === true,
    perCustomerLimit: Math.max(0, Math.floor(Number(d.perCustomerLimit) || 0)),
    maxDiscountCents: Math.max(0, Math.floor(Number(d.maxDiscountCents) || 0)),
    fulfillment: d.fulfillment === "pickup" || d.fulfillment === "delivery" ? d.fulfillment : "any",
    discountProductIds: Array.isArray(d.discountProductIds) ? d.discountProductIds.filter((id): id is string => typeof id === "string").slice(0, 40) : [],
    ...(bundle ? { bundle } : {}),
    gifts: Array.isArray(d.gifts) ? d.gifts.filter(g => g && typeof g.productId === "string" && Number.isSafeInteger(g.units) && g.units > 0 && g.units <= 120).map(g => ({ productId: g.productId, units: g.units })).slice(0, 10) : [],
  };
}

/** A coupon represents as many complete 6+6 combinations as the customer buys. */
export function bundleCount(c: Coupon, items: OrderItem[]): number {
  if (!c.bundle || items.some(i => i.promotionGift)) return 0;
  if (items.some(i => i.productId !== c.bundle!.classicProductId && !c.bundle!.filledProductIds.includes(i.productId))) return 0;
  const classics = items.filter(i => i.productId === c.bundle!.classicProductId)
    .reduce((n, i) => n + (i.unit === "dozen" ? i.qty * 12 : i.qty), 0);
  const filled = items.filter(i => c.bundle!.filledProductIds.includes(i.productId))
    .reduce((n, i) => n + (i.unit === "dozen" ? i.qty * 12 : i.qty), 0);
  const count = Math.round(classics / 6);
  return count >= 1 && Math.abs(classics - filled) < 0.001 && Math.abs(classics - count * 6) < 0.001 ? count : 0;
}

/** Exact packs of 6 classics + 6 filled each, on the required delivery date. */
export function checkBundle(c: Coupon, items: OrderItem[], date: string | null | undefined): CouponCheck {
  if (!c.bundle) return { ok: true };
  if (date !== c.bundle.deliveryDate) return { ok: false, reason: `Esta promoción es solo para entrega el ${c.bundle.deliveryDate}.` };
  const count = bundleCount(c, items);
  if (!count) return { ok: false, reason: "El combo requiere cantidades iguales en múltiplos de 6: 6 clásicas + 6 rellenas por cada combo. Puedes pedir 12+12 por $70. Solo se admiten variedades incluidas en el combo." };
  const itemsCents = items.reduce((sum, i) => sum + i.lineTotalCents, 0);
  if (itemsCents < count * c.bundle.priceCents) return { ok: false, reason: "El precio actual del carrito es inferior al precio de los combos." };
  return { ok: true };
}

export interface CouponCheck {
  ok: boolean;
  reason?: string;
}

/**
 * Validate a coupon against an order's items subtotal (delivery fee excluded).
 * `now` is epoch ms (passed in so callers control the clock).
 */
export function checkCoupon(c: Coupon, itemsCents: number, now: number, fulfillment?: "pickup" | "delivery"): CouponCheck {
  if (!c.active) return { ok: false, reason: "Ese cupón no está disponible." };
  if (c.startsAt && now < c.startsAt) return { ok: false, reason: "Ese cupón todavía no está vigente." };
  if (c.expiresAt && now >= c.expiresAt) return { ok: false, reason: "Ese cupón venció." };
  if (c.usageLimit > 0 && c.usedCount >= c.usageLimit) return { ok: false, reason: "Ese cupón ya no tiene usos." };
  if (c.minCents > 0 && itemsCents < c.minCents) {
    return { ok: false, reason: `Necesitas un mínimo de $${(c.minCents / 100).toFixed(2)} para ese cupón.` };
  }
  if (c.fulfillment && c.fulfillment !== "any" && c.fulfillment !== fulfillment) {
    return { ok: false, reason: c.fulfillment === "pickup" ? "Esta promoción es para pickup." : "Esta promoción es para delivery." };
  }
  return { ok: true };
}

/**
 * Compute the discount in cents for a valid coupon.
 * - percent: value% off the items subtotal
 * - fixed: value cents off (capped at the items subtotal)
 * - shipping: covers the delivery fee
 * Never returns more than itemsCents + feeCents.
 */
export function discountFor(c: Coupon, itemsCents: number, feeCents: number): number {
  let d = 0;
  if (c.type === "percent") {
    const pct = Math.max(0, Math.min(100, c.value));
    d = Math.round((itemsCents * pct) / 100);
  } else if (c.type === "fixed") {
    d = Math.min(Math.max(0, Math.round(c.value)), itemsCents);
  } else if (c.type === "shipping") {
    d = feeCents;
  }
  if (c.type !== "shipping") {
    if (c.maxDiscountCents && c.maxDiscountCents > 0) d = Math.min(d, c.maxDiscountCents);
    if (c.freeShipping) d += feeCents;
  }
  return Math.max(0, Math.min(d, itemsCents + feeCents));
}

/** Product targeting never discounts gifts or changes the paid cart minimum. */
export function promotionDiscount(c: Coupon, items: OrderItem[], feeCents: number): number {
  if (c.bundle) {
    const count = bundleCount(c, items);
    if (!count) return 0; // Authoritative validation still rejects an incomplete bundle.
    return Math.max(0, items.reduce((sum, i) => sum + i.lineTotalCents, 0) - count * c.bundle.priceCents);
  }
  const ids = c.discountProductIds ?? [];
  const eligible = items.filter(i => !i.promotionGift && (!ids.length || ids.includes(i.productId)))
    .reduce((sum, i) => sum + i.lineTotalCents, 0);
  return discountFor(c, eligible, feeCents);
}

/** Awards are calculated from trusted catalog data, never client-supplied prices or quantities. */
export function promotionGiftItems(c: Coupon, catalog: Record<string, Product>): OrderItem[] {
  return (c.gifts ?? []).map(g => {
    const p = catalog[g.productId];
    if (!p || !p.active || !Number.isSafeInteger(g.units) || g.units < 1 || g.units > 120) {
      throw new Error("Uno de los regalos de esta promoción ya no está disponible.");
    }
    return { productId: p.id, name: p.nameEs, emoji: p.emoji, unit: p.unit,
      qty: p.unit === "dozen" ? g.units / 12 : g.units,
      unitPriceCents: 0, lineTotalCents: 0, promotionGift: true, giftUnits: g.units };
  });
}

export function promotionNeedsAccount(c: Coupon, referrerUid?: unknown): boolean {
  return c.requireAccount === true || !!referrerUid || c.firstPurchaseOnly === true || (c.giftsFirstPurchaseOnly === true && !!c.gifts?.length) || (c.perCustomerLimit ?? 0) > 0;
}

/** Strict admin input. Omitted keys are preserved when an older editor updates a coupon. */
export function promotionConfig(body: Record<string, unknown>): Partial<Coupon> {
  const out: Partial<Coupon> = {};
  for (const key of ["freeShipping", "firstPurchaseOnly", "giftsFirstPurchaseOnly", "requireAccount"] as const) if (key in body) {
    if (typeof body[key] !== "boolean") throw new Error("Revisa las condiciones de la promoción.");
    out[key] = body[key];
  }
  for (const [key, max] of [["perCustomerLimit", 1000], ["maxDiscountCents", 10_000_000]] as const) if (key in body) {
    const value = Number(body[key]);
    if (!Number.isSafeInteger(value) || value < 0 || value > max) throw new Error("Revisa el límite por cliente o el descuento máximo.");
    out[key] = value;
  }
  if ("fulfillment" in body) {
    if (!["any", "pickup", "delivery"].includes(body.fulfillment as string)) throw new Error("Elige dónde se aplica la promoción.");
    out.fulfillment = body.fulfillment as Coupon["fulfillment"];
  }
  if ("discountProductIds" in body) {
    const ids = body.discountProductIds;
    if (!Array.isArray(ids) || ids.length > 40 || ids.some(id => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(id)) || new Set(ids).size !== ids.length) throw new Error("Revisa los productos que reciben el descuento.");
    out.discountProductIds = ids;
  }
  if ("bundle" in body) {
    if (body.bundle === null) { /* Clearing is handled with FieldValue.delete in the admin route. */ }
    else {
      const bundle = readBundle(body.bundle);
      if (!bundle) throw new Error("Revisa el precio, fecha y productos del combo.");
      out.bundle = bundle;
    }
  }
  if ("gifts" in body) {
    const gifts = body.gifts;
    if (!Array.isArray(gifts) || gifts.length > 10 || gifts.some(g => !g || typeof g !== "object" || typeof g.productId !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(g.productId) || !Number.isSafeInteger(g.units) || g.units < 1 || g.units > 120) || new Set(gifts.map(g => g.productId)).size !== gifts.length) throw new Error("Elige productos de regalo distintos y entre 1 y 120 unidades de cada uno.");
    out.gifts = gifts.map(g => ({ productId: g.productId, units: g.units }));
  }
  return out;
}

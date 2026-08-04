import type { Coupon, CouponType } from "./types";

/** Normalize a user-typed code to the doc id form (uppercase, no spaces). */
export function normalizeCode(raw: unknown): string {
  return String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40);
}

/** Coerce a Firestore doc into a Coupon (with safe defaults). */
export function couponFromData(code: string, d: Record<string, unknown>): Coupon {
  const type = (["percent", "fixed", "shipping"] as CouponType[]).includes(d.type as CouponType)
    ? (d.type as CouponType)
    : "percent";
  return {
    code,
    type,
    value: Number(d.value) || 0,
    active: d.active !== false,
    minCents: Number(d.minCents) || 0,
    expiresAt: typeof d.expiresAt === "number" ? d.expiresAt : null,
    usageLimit: Number(d.usageLimit) || 0,
    usedCount: Number(d.usedCount) || 0,
    createdAt: Number(d.createdAt) || 0,
  };
}

export interface CouponCheck {
  ok: boolean;
  reason?: string;
}

/**
 * Validate a coupon against an order's items subtotal (delivery fee excluded).
 * `now` is epoch ms (passed in so callers control the clock).
 */
export function checkCoupon(c: Coupon, itemsCents: number, now: number): CouponCheck {
  if (!c.active) return { ok: false, reason: "Ese cupón no está disponible." };
  if (c.expiresAt && now > c.expiresAt) return { ok: false, reason: "Ese cupón venció." };
  if (c.usageLimit > 0 && c.usedCount >= c.usageLimit) return { ok: false, reason: "Ese cupón ya no tiene usos." };
  if (c.minCents > 0 && itemsCents < c.minCents) {
    return { ok: false, reason: `Necesitas un mínimo de $${(c.minCents / 100).toFixed(2)} para ese cupón.` };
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
  return Math.max(0, Math.min(d, itemsCents + feeCents));
}

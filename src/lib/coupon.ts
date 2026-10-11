import type { Coupon, CouponType } from "./types";

/** Normalize a user-typed code to the doc id form (uppercase, no spaces). */
export function normalizeCode(raw: unknown): string {
  return String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40);
}

export const validCouponCode = (code: string) => /^[A-Z0-9_-]{3,40}$/.test(code);

export function couponStatus(c: Coupon, now = Date.now()): string {
  if (c.memberGroupId) return "Retirado";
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

/** Coerce a Firestore doc into a Coupon (with safe defaults). */
export function couponFromData(code: string, d: Record<string, unknown>): Coupon {
  const type = (["percent", "fixed", "shipping"] as CouponType[]).includes(d.type as CouponType)
    ? (d.type as CouponType)
    : "percent";
  return {
    code,
    ...(Number.isSafeInteger(d.maxDiscountCents) && Number(d.maxDiscountCents) > 0 ? { maxDiscountCents: Number(d.maxDiscountCents) } : {}),
    ...(typeof d.notes === "string" ? { notes: d.notes.slice(0, 500) } : {}),
    memberGroupId: typeof d.memberGroupId === "string" ? d.memberGroupId : "",
    partner: typeof d.partner === "string" ? d.partner.slice(0, 80) : "",
    startsAt: typeof d.startsAt === "number" ? d.startsAt : null,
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
  if (c.startsAt && now < c.startsAt) return { ok: false, reason: "Ese cupón todavía no está vigente." };
  if (c.expiresAt && now >= c.expiresAt) return { ok: false, reason: "Ese cupón venció." };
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
  if (c.type === "percent" && typeof c.maxDiscountCents === "number" && Number.isSafeInteger(c.maxDiscountCents) && c.maxDiscountCents > 0) d = Math.min(d, c.maxDiscountCents);
  return Math.max(0, Math.min(d, itemsCents + feeCents));
}

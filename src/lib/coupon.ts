/** The ordinary promotion engine is unchanged; seasonal rules stay isolated here. */
export * from "./couponBase";
import { checkCoupon as regularCheck, promotionDiscount as regularDiscount, type CouponCheck } from "./couponBase";
import type { Coupon, OrderItem } from "./types";
import { THANKSGIVING, thanksgivingContract, thanksgivingDiscount, thanksgivingOpen } from "./thanksgiving";

export function checkCoupon(c: Coupon, itemsCents: number, now: number, fulfillment?: "pickup" | "delivery"): CouponCheck {
  const check = regularCheck(c, itemsCents, now, fulfillment);
  if (!check.ok || c.code !== THANKSGIVING.code) return check;
  if (!thanksgivingOpen(now)) return { ok: false, reason: "La promoción de Thanksgiving ya no está disponible." };
  if (!thanksgivingContract(c)) return { ok: false, reason: "Esta promoción está en revisión. Retírala para continuar con el pedido normal." };
  return check;
}

export function promotionDiscount(c: Coupon, items: OrderItem[], feeCents: number): number {
  if (c.code !== THANKSGIVING.code) return regularDiscount(c, items, feeCents);
  return thanksgivingContract(c) ? thanksgivingDiscount(items) : 0;
}

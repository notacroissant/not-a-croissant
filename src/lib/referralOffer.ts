import { checkCoupon, couponFromData, couponStatus } from "./coupon";

export type ReferralStatus = "active" | "paused" | "expired" | "exhausted" | "scheduled" | "unavailable";

export interface ReferralOffer {
  code: string;
  uses: number;
  usageLimit: number;
  remainingUses: number | null;
  expiresAt: number | null;
  startsAt: number | null;
  status: ReferralStatus;
  canShare: boolean;
}

const STATUS: Record<string, ReferralStatus> = {
  Activo: "active", Pausado: "paused", Vencido: "expired", Agotado: "exhausted", Programado: "scheduled",
};

/** Public referral details use the same availability rules as coupon checkout. */
export function referralOffer(code: string, data: Record<string, unknown>, now = Date.now()): ReferralOffer {
  const coupon = couponFromData(code, data);
  const status = STATUS[couponStatus(coupon, now)] ?? "unavailable";
  return {
    code,
    uses: coupon.usedCount,
    usageLimit: coupon.usageLimit,
    remainingUses: coupon.usageLimit > 0 ? Math.max(0, coupon.usageLimit - coupon.usedCount) : null,
    expiresAt: coupon.expiresAt ?? null,
    startsAt: coupon.startsAt ?? null,
    status,
    // The order subtotal is unknown here; this check concerns availability,
    // leaving minimum spend and welcome eligibility to the actual checkout.
    canShare: status === "active" && checkCoupon(coupon, coupon.minCents, now).ok,
  };
}

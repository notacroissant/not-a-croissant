import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { normalizeCode, couponFromData, checkCoupon, discountFor } from "@/lib/coupon";

export const runtime = "nodejs";

/**
 * Validate a coupon for display in the checkout (no auth). The authoritative
 * check + redemption happens in /api/orders when the order is created.
 * Query: ?code=XXX&itemsCents=1234&feeCents=1000
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = normalizeCode(url.searchParams.get("code"));
  if (!code) return NextResponse.json({ valid: false, reason: "Ingresá un código." });

  const itemsCents = Math.max(0, Math.round(Number(url.searchParams.get("itemsCents")) || 0));
  const feeCents = Math.max(0, Math.round(Number(url.searchParams.get("feeCents")) || 0));

  const snap = await adminDb().doc(`coupons/${code}`).get();
  if (!snap.exists) return NextResponse.json({ valid: false, reason: "Ese cupón no existe." });

  const coupon = couponFromData(code, snap.data() as Record<string, unknown>);
  const check = checkCoupon(coupon, itemsCents, Date.now());
  if (!check.ok) return NextResponse.json({ valid: false, reason: check.reason });

  const discountCents = discountFor(coupon, itemsCents, feeCents);
  return NextResponse.json({
    valid: true,
    code,
    type: coupon.type,
    value: coupon.value,
    discountCents,
  });
}

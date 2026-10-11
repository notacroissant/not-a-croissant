import { checkReferral } from "@/lib/referralServer";
import { NextResponse } from "next/server";
import { couponMembership, verifiedMemberAccount } from "@/lib/membersServer";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { normalizeCode, validCouponCode, couponFromData, checkCoupon, discountFor } from "@/lib/coupon";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";

export const runtime = "nodejs";

/**
 * Validate a coupon for display in the checkout (no auth). The authoritative
 * check + reservation happens in /api/orders when the order is created;
 * the first confirmed positive payment consumes welcome eligibility.
 * Query: ?code=XXX&itemsCents=1234&feeCents=1000
 *
 * Rate-limited by IP: public + unauthenticated + a "that coupon doesn't exist"
 * answer is a perfect oracle for guessing discount codes. The message stays
 * honest on purpose — a customer mistyping a code is an everyday event and
 * deserves a real answer; the limit is what makes guessing impractical.
 */
export async function GET(req: Request) {
  const rl = await rateLimit(`coupon:${clientIp(req)}`, 20, 10 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  const url = new URL(req.url);
  const code = normalizeCode(url.searchParams.get("code"));
  if (!validCouponCode(code)) return NextResponse.json({ valid: false, reason: "Ingresa un código." });

  const itemsCents = Math.max(0, Math.round(Number(url.searchParams.get("itemsCents")) || 0));
  const feeCents = Math.max(0, Math.round(Number(url.searchParams.get("feeCents")) || 0));

  const snap = await adminDb().doc(`coupons/${code}`).get();
  if (!snap.exists) return NextResponse.json({ valid: false, reason: "Ese cupón no existe." });

  const referrerUid = snap.data()?.referrerUid;
  let releasedUses = 0;
  if (typeof referrerUid === "string" && referrerUid) {
    const decoded = await verifyBearer(req.headers.get("authorization"));
    const account = decoded && decoded.guest !== true ? await verifiedMemberAccount(decoded.uid) : null;
    const check = await checkReferral(referrerUid, account);
    if (check.reason) return NextResponse.json({ valid: false, reason: check.reason, ...(check.pendingOrderId ? { pendingOrderId: check.pendingOrderId } : {}) });
    releasedUses = check.releasedCouponUses[code] ?? 0;
  }
  const coupon = couponFromData(code, snap.data() as Record<string, unknown>);
  coupon.usedCount = Math.max(0, coupon.usedCount - releasedUses);
  if (coupon.memberGroupId) {
    const decoded = await verifyBearer(req.headers.get("authorization"));
    const account = decoded && decoded.guest !== true ? await verifiedMemberAccount(decoded.uid) : null;
    if (!await couponMembership(null, coupon.memberGroupId, account)) return NextResponse.json({ valid: false, reason: "Este cupón requiere una cuenta verificada con membresía activa del grupo. Abre tu invitación para activarla." });
  }
  const check = checkCoupon(coupon, itemsCents, Date.now());
  if (!check.ok) return NextResponse.json({ valid: false, reason: check.reason });

  const discountCents = discountFor(coupon, itemsCents, feeCents);
  if (!discountCents) return NextResponse.json({ valid: false, reason: coupon.type === "shipping" ? "Este cupón necesita un pedido con delivery." : "Este cupón no aplica al carrito actual." });
  return NextResponse.json({
    valid: true,
    code,
    type: coupon.type,
    value: coupon.value,
    discountCents,
  });
}

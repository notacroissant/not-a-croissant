import { checkReferral } from "@/lib/referralServer";
import { NextResponse } from "next/server";
import { verifiedCustomerAccount } from "@/lib/verifiedCustomerAccount";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { normalizeCode, validCouponCode, couponFromData, checkCoupon, discountFor, promotionDiscount, promotionGiftItems, promotionNeedsAccount, checkBundle } from "@/lib/coupon";
import { checkPromotionUsage } from "@/lib/promotionUsage";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { lineTotalCents, snapQty, MAX_QTY } from "@/lib/catalog";
import type { OrderItem } from "@/lib/types";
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

  let itemsCents = Math.max(0, Math.round(Number(url.searchParams.get("itemsCents")) || 0));
  const feeCents = Math.max(0, Math.round(Number(url.searchParams.get("feeCents")) || 0));

  const snap = await adminDb().doc(`coupons/${code}`).get();
  if (!snap.exists) return NextResponse.json({ valid: false, reason: "Ese cupón no existe." });

  const referrerUid = snap.data()?.referrerUid;
  const coupon = couponFromData(code, snap.data() as Record<string, unknown>);
  const decoded = promotionNeedsAccount(coupon, referrerUid) ? await verifyBearer(req.headers.get("authorization")) : null;
  const account = decoded ? await verifiedCustomerAccount(decoded.uid) : null;
  if (coupon.requireAccount && (!account || decoded?.guest === true || decoded?.uid.startsWith("guest_"))) return NextResponse.json({ valid: false, requiresAccount: true, reason: "Esta promoción requiere una cuenta con correo verificado. Inicia sesión o regístrate." });
  if (promotionNeedsAccount(coupon, referrerUid) && !account && (!decoded || decoded.guest === true)) return NextResponse.json({ valid: false, requiresEmailVerification: true, reason: "Verifica tu correo para aplicar esta promoción sin crear una cuenta." });
  let releasedUses = 0;
  let releasedGiftOrderIds: string[] = [];
  if (coupon.giftsFirstPurchaseOnly && coupon.gifts?.length && !coupon.firstPurchaseOnly && !referrerUid) {
    if (!account) return NextResponse.json({ valid: false, reason: "Para recibir el regalo de primera compra, inicia sesión y verifica tu correo." });
    const gift = await checkReferral(null, account);
    releasedUses = gift.releasedCouponUses[code] ?? 0;
    releasedGiftOrderIds = gift.releasedOrderIds ?? [];
    if (gift.reason) coupon.gifts = [];
  }
  if (typeof referrerUid === "string" && referrerUid || coupon.firstPurchaseOnly) {
    const check = await checkReferral(typeof referrerUid === "string" ? referrerUid : null, account);
    if (check.reason) return NextResponse.json({ valid: false, reason: check.reason, ...(check.pendingOrderId ? { pendingOrderId: check.pendingOrderId } : {}) });
    releasedUses = check.releasedCouponUses[code] ?? 0;
  }
  if (!referrerUid && !coupon.firstPurchaseOnly) {
    const usage = await checkPromotionUsage(coupon, account, null, undefined, releasedGiftOrderIds);
    if (usage.reason) return NextResponse.json({ valid: false, reason: usage.reason, ...(usage.pendingOrderId ? { pendingOrderId: usage.pendingOrderId } : {}) });
    releasedUses += usage.releasedUses;
  }
  const fulfillment = url.searchParams.get("fulfillment") === "delivery" ? "delivery" : "pickup";
  const cart = url.searchParams.get("cart");
  const catalog = cart || coupon.gifts?.length || coupon.discountProductIds?.length ? await getCatalogById() : {};
  let paidItems: OrderItem[] | null = null;
  if (cart) {
    try {
      const lines = JSON.parse(cart);
      if (!Array.isArray(lines) || !lines.length || lines.length > 40 || new Set(lines.map(l => l?.productId)).size !== lines.length) throw new Error();
      paidItems = lines.map(l => {
        const p = catalog[l?.productId];
        if (!p?.active || typeof l.qty !== "number" || !Number.isFinite(l.qty) || l.qty <= 0 || l.qty > MAX_QTY) throw new Error();
        const qty = snapQty(p, l.qty);
        if (qty <= 0) throw new Error();
        return { productId: p.id, name: p.nameEs, emoji: p.emoji, unit: p.unit, qty, unitPriceCents: p.priceCents, lineTotalCents: lineTotalCents(p, qty) };
      });
      itemsCents = paidItems!.reduce((sum, i) => sum + i.lineTotalCents, 0);
    } catch { return NextResponse.json({ valid: false, reason: "Actualiza el carrito y vuelve a aplicar la promoción." }); }
  } else if (coupon.bundle) return NextResponse.json({ valid: false, reason: "Actualiza el carrito para aplicar esta promoción." });
  else if (coupon.discountProductIds?.length) return NextResponse.json({ valid: false, reason: "Actualiza la página para aplicar esta promoción a sus productos." });
  coupon.usedCount = Math.max(0, coupon.usedCount - releasedUses);
  const check = checkCoupon(coupon, itemsCents, Date.now(), fulfillment);
  const bundleCheck = coupon.bundle ? checkBundle(coupon, paidItems ?? [], url.searchParams.get("pickupDate")) : { ok: true };
  if (!check.ok) return NextResponse.json({ valid: false, reason: check.reason });
  if (!bundleCheck.ok) return NextResponse.json({ valid: false, reason: bundleCheck.reason });

  let gifts: OrderItem[];
  try { gifts = promotionGiftItems(coupon, catalog); }
  catch (error) { return NextResponse.json({ valid: false, reason: (error as Error).message }); }
  const discountCents = paidItems ? promotionDiscount(coupon, paidItems, feeCents) : discountFor(coupon, itemsCents, feeCents);
  if (!discountCents && !gifts.length && !coupon.bundle) return NextResponse.json({ valid: false, reason: coupon.type === "shipping" ? "Este cupón necesita un pedido con delivery." : "Este cupón no aplica al carrito actual." });
  return NextResponse.json({
    valid: true,
    code,
    type: coupon.type,
    value: coupon.value,
    discountCents,
    gifts,
    firstPurchaseOnly: coupon.firstPurchaseOnly,
    giftsFirstPurchaseOnly: coupon.giftsFirstPurchaseOnly,
    perCustomerLimit: coupon.perCustomerLimit,
  });
}


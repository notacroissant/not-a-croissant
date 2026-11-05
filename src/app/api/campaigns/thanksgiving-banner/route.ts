import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { couponFromData, checkCoupon } from "@/lib/coupon";
import { isDeliveryDate } from "@/lib/serviceSchedule";
import { publicStoreConfig } from "@/lib/storeConfig";
import { newYorkDateStart } from "@/lib/format";
import { MIN_LEAD_HOURS } from "@/lib/catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const code = "THANKSNOT35";
const deliveryDate = "2026-11-26";
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const unavailable = () => NextResponse.json({ available: false }, { headers });

/** Show an offer only when the REAL Firestore coupon is active and valid. */
export async function GET() {
  try {
    const db = adminDb();
    const [couponDoc, storeDoc] = await Promise.all([
      db.doc("coupons/" + code).get(), db.doc("config/store").get(),
    ]);
    if (!couponDoc.exists || !storeDoc.exists) return unavailable();
    const raw = couponDoc.data() as Record<string, unknown>;
    const storeRaw = storeDoc.data() as Record<string, unknown>;
    const coupon = couponFromData(code, raw);
    const store = publicStoreConfig(storeRaw);
    const bundle = coupon.bundle;
    const now = Date.now();
    const dateStart = newYorkDateStart(deliveryDate);
    if (dateStart === null || now >= dateStart - MIN_LEAD_HOURS * 3600000 + 1) return unavailable();
    // Use the SAME lifecycle and fulfillment rules as checkout. Requiring
    // raw.active === true, a mandatory expiry, or fulfillment === "delivery"
    // hid legitimate active coupons (including "any" fulfillment).
    // The customer still must satisfy the exact 6+6 bundle in checkout.
    const validForDelivery = checkCoupon(coupon, Math.max(3500, coupon.minCents), now, "delivery").ok;
    if (storeRaw.thanksgivingThemeEnabled === false ||
      !store.preordersOpen || !isDeliveryDate(deliveryDate, store) ||
      !bundle || bundle.priceCents !== 3500 || bundle.deliveryDate !== deliveryDate ||
      coupon.type !== "fixed" || !validForDelivery) return unavailable();
    return NextResponse.json({ available: true, code, price: 35, deliveryDate }, { headers });
  } catch {
    return unavailable();
  }
}

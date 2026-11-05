import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { getSiteMedia } from "@/lib/firebase/siteMediaServer";
import { checkCoupon, couponFromData } from "@/lib/coupon";
import { docenasDelDia, type PedidoDelDia } from "@/lib/agenda";
import { deliverySchedule, isDeliveryDate } from "@/lib/serviceSchedule";
import { THANKSGIVING, thanksgivingCatalogReady, thanksgivingCoupon, thanksgivingOpen } from "@/lib/thanksgiving";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MARKER = "campaigns/thanksgiving-2026";
const headers = { "Cache-Control": "no-store" };
const enabled = () => process.env.THANKSGIVING_2026_ENABLED === "true";

/** Read only. Marketing can disappear without affecting the ordinary storefront. */
export async function GET() {
  const now = Date.now();
  const unavailable = () => NextResponse.json({ active: false, now }, { headers });
  if (!enabled() || !thanksgivingOpen(now)) return unavailable();
  try {
    const db = adminDb();
    const [marker, snap, config, catalog] = await Promise.all([
      db.doc(MARKER).get(), db.doc(`coupons/${THANKSGIVING.code}`).get(),
      db.doc("config/store").get(), getCatalogById(),
    ]);
    if (!marker.exists || !snap.exists || !thanksgivingCatalogReady(catalog)) return unavailable();
    const coupon = couponFromData(THANKSGIVING.code, snap.data()!);
    if (!checkCoupon(coupon, THANKSGIVING.regularCents, now, "delivery").ok) return unavailable();
    const cfg = config.data() ?? {};
    if (cfg.preordersOpen === false || (Array.isArray(cfg.blockedDates) && cfg.blockedDates.includes(THANKSGIVING.date))
      || !isDeliveryDate(THANKSGIVING.date, deliverySchedule(cfg))) return unavailable();
    const capacity = Number(cfg.maxDozensPerDay) || 0;
    if (capacity > 0) {
      const orders = db.collection("orders");
      const snapshots = await Promise.all([
        orders.where("pickupDate", "==", THANKSGIVING.date).get(),
        orders.where("confirmedDate", "==", THANKSGIVING.date).get(),
      ]);
      const day = new Map<string, PedidoDelDia>();
      for (const snapshot of snapshots) snapshot.forEach(doc => day.set(doc.id, doc.data() as PedidoDelDia));
      if (capacity - docenasDelDia(THANKSGIVING.date, [...day.values()], now) < 1) return unavailable();
    }
    const media = await getSiteMedia();
    return NextResponse.json({ active: true, code: THANKSGIVING.code, priceCents: THANKSGIVING.priceCents,
      date: THANKSGIVING.date, expiresAt: Math.min(THANKSGIVING.endsAt, coupon.expiresAt || THANKSGIVING.endsAt),
      now, imageUrl: media.heroUrl }, { headers });
  } catch {
    return unavailable();
  }
}

/** One-time, secret-protected release initialization. Never called by customer UI.
 * No request fields are accepted. Preview deployments cannot mutate production data.
 * The marker prevents a paused/deleted campaign from being recreated or reset.
 */
export async function POST(req: Request) {
  const expected = process.env.THANKSGIVING_2026_ACTIVATION_TOKEN || "";
  const supplied = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const a = Buffer.from(expected), b = Buffer.from(supplied);
  if (a.length < 32 || a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "No autorizado." }, { status: 403, headers });
  }
  if (process.env.VERCEL_ENV !== "production" || !enabled() || !thanksgivingOpen()) {
    return NextResponse.json({ error: "La activación no está disponible en este entorno o fecha." }, { status: 409, headers });
  }
  if (!thanksgivingCatalogReady(await getCatalogById())) {
    return NextResponse.json({ error: "Revisa los productos y precios antes de activar la campaña." }, { status: 409, headers });
  }
  try {
    const db = adminDb();
    const markerRef = db.doc(MARKER), couponRef = db.doc(`coupons/${THANKSGIVING.code}`), configRef = db.doc("config/store");
    const result = await db.runTransaction(async tx => {
      const [marker, coupon, config] = await Promise.all([tx.get(markerRef), tx.get(couponRef), tx.get(configRef)]);
      if (marker.exists) return "already-initialized";
      if (coupon.exists) throw new Error("Ya existe una promoción con ese código; no se ha sobrescrito.");
      const cfg = config.data() ?? {};
      const schedule = deliverySchedule(cfg);
      if (cfg.preordersOpen === false || (Array.isArray(cfg.blockedDates) && cfg.blockedDates.includes(THANKSGIVING.date))
        || schedule.deliveryExceptions[THANKSGIVING.date] === false) {
        throw new Error("El obrador tiene esa fecha cerrada. No se ha cambiado su disponibilidad.");
      }
      tx.create(couponRef, thanksgivingCoupon());
      tx.set(configRef, { deliveryExceptions: { [THANKSGIVING.date]: true } }, { merge: true });
      tx.create(markerRef, { code: THANKSGIVING.code, initializedAt: Date.now(), deliveryDate: THANKSGIVING.date,
        source: "approved-seasonal-release", version: 1 });
      return "initialized";
    });
    return NextResponse.json({ status: result, code: THANKSGIVING.code }, { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "No se pudo activar la campaña." }, { status: 409, headers });
  }
}

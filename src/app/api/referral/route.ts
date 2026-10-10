import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { referralOffer } from "@/lib/referralOffer";

export const runtime = "nodejs";

/** Cuántas veces vale un código de referido, y cuánto dura. */
const REFERIDO_USOS = 10;
const REFERIDO_DIAS = 90;

/**
 * Personal referral code = a regular 10%-off coupon owned by the customer
 * (doc id = code, with `referrerUid`). Created lazily on first request; usage
 * is the coupon's own usedCount (incremented by /api/orders on each redeem).
 */
export async function GET(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 401 });

  // También por IP: crear cuentas en Firebase es gratis, así que un límite
  // que sólo mira la cuenta se salta sacando cuentas nuevas.
  const rlIp = await rateLimit(`referral-ip:${clientIp(req)}`, 60, 60 * 60 * 1000);
  if (!rlIp.ok) return tooManyRequests(rlIp.retryAfterSec);
  const rl = await rateLimit(`referral:${decoded.uid}`, 60, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  const db = adminDb();
  const userRef = db.doc(`users/${decoded.uid}`);
  const prof = (await userRef.get()).data() ?? {};

  let code = typeof prof.referralCode === "string" ? prof.referralCode : "";
  if (!code) {
    // Readable + stable: first name (letters only) + uid-derived suffix.
    const first = String(prof.name ?? decoded.name ?? "AMIGO")
      .trim()
      .split(/\s+/)[0]
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z]/g, "")
      .toUpperCase()
      .slice(0, 8) || "AMIGO";
    const suffix = decoded.uid.replace(/[^a-zA-Z0-9]/g, "").slice(-4).toUpperCase();
    code = `${first}-${suffix}`;
    await userRef.set({ referralCode: code }, { merge: true });
  }

  /**
   * El cupón de referido: acotado, y no perpetuo.
   *
   * Se acuñaba con `usageLimit: 0` (usos ilimitados) y `expiresAt: null` (sin
   * caducidad). Cualquiera pedía el suyo en dos minutos y se quedaba con un 10%
   * para siempre, canjeable desde una segunda cuenta tantas veces como
   * quisiera. Un descuento que no caduca es un descuento que sigue vivo el año
   * que viene, cuando ya nadie se acuerda de por qué existe.
   */
  const couponRef = db.doc(`coupons/${code}`);
  const coupon = await couponRef.get();
  const now = Date.now();
  let couponData = coupon.data() ?? {};
  if (!coupon.exists) {
    couponData = {
      code,
      type: "percent",
      value: 10,
      active: true,
      minCents: 0,
      expiresAt: now + REFERIDO_DIAS * 24 * 60 * 60 * 1000,
      usageLimit: REFERIDO_USOS,
      usedCount: 0,
      referrerUid: decoded.uid,
      createdAt: now,
    };
    await couponRef.set(couponData);
  }

  const offer = referralOffer(code, couponData, now);
  // A profile's saved code is not permission to share someone else's coupon.
  if (couponData.referrerUid !== decoded.uid) {
    offer.status = "unavailable";
    offer.canShare = false;
  }
  return NextResponse.json(offer, { headers: { "Cache-Control": "private, no-store" } });
}

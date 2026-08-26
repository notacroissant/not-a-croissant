import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { getCatalogById } from "@/lib/firebase/catalogServer";

export const runtime = "nodejs";

/**
 * Weekly subscription (one per user, doc `subscriptions/{uid}`), managed
 * owner-only via this API (admin SDK — no client Firestore rules involved).
 * Every Monday the weekly cron turns active subscriptions into reserved orders
 * for that week's batch; the customer pays from "Mis pedidos" as usual.
 */

export async function GET(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 401 });
  const snap = await adminDb().doc(`subscriptions/${decoded.uid}`).get();
  return NextResponse.json({ subscription: snap.exists ? snap.data() : null });
}

export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 401 });


  // También por IP: crear cuentas en Firebase es gratis, así que un límite
  // que sólo mira la cuenta se salta sacando cuentas nuevas.
  const rlIp = await rateLimit(`subscription-ip:${clientIp(req)}`, 50, 60 * 60 * 1000);
  if (!rlIp.ok) return tooManyRequests(rlIp.retryAfterSec);
  const rl = await rateLimit(`subscription:${decoded.uid}`, 40, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let body: { items?: Record<string, number>; fulfillment?: string; active?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const catalog = await getCatalogById();
  const items: Record<string, number> = {};
  for (const [id, raw] of Object.entries(body.items ?? {})) {
    const p = catalog[id];
    const qty = Math.round(Number(raw));
    if (!p || p.active === false || !Number.isFinite(qty) || qty <= 0) continue;
    items[id] = Math.min(qty, 50);
  }
  const fulfillment = body.fulfillment === "delivery" ? "delivery" : "pickup";
  const active = body.active === true;

  if (active && Object.keys(items).length === 0) {
    return NextResponse.json({ error: "Elige al menos un producto." }, { status: 400 });
  }
  if (active && fulfillment === "delivery") {
    // Delivery needs a saved address (the cron uses it to build the order).
    const prof = (await adminDb().doc(`users/${decoded.uid}`).get()).data();
    if (!prof?.address?.line1) {
      return NextResponse.json({ error: "Guarda tu dirección en Mi cuenta para elegir delivery." }, { status: 400 });
    }
  }

  const ref = adminDb().doc(`subscriptions/${decoded.uid}`);
  const existing = await ref.get();
  await ref.set(
    {
      uid: decoded.uid,
      items,
      fulfillment,
      active,
      updatedAt: Date.now(),
      ...(existing.exists ? {} : { createdAt: Date.now() }),
    },
    { merge: true }
  );

  return NextResponse.json({ ok: true });
}

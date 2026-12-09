import { comprobarDireccion, textoDeDireccion } from "@/lib/direccionServer";
import { deliveryAreaIssue, deliveryAreaResponse, deliveryAreaStatus } from "@/lib/deliveryArea";
import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { subscriptionIssueMessage, validateSubscriptionSelection, type SubscriptionIssue } from "@/lib/subscriptionRules";

import { nextWeeklyRun } from "@/lib/subscriptionSchedule";
import { isServiceDateValid, weeklyServiceDate } from "@/lib/serviceSchedule";
import { DEFAULT_DELIVERY_FEE_CENTS } from "@/lib/fees";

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
  const cfg = (await adminDb().doc("config/store").get()).data() ?? {};
  const now = Date.now();
  const upcoming = nextWeeklyRun(now);
  return NextResponse.json({ subscription: snap.exists ? snap.data() : null, upcoming: {
    ...upcoming,
    pickupDate: weeklyServiceDate(upcoming.batchDate, "pickup", cfg, date => isServiceDateValid(date, "pickup", cfg, now)),
    deliveryDate: weeklyServiceDate(upcoming.batchDate, "delivery", cfg, date => isServiceDateValid(date, "delivery", cfg, now)),
    deliveryFeeCents: typeof cfg.deliveryFeeCents === "number" ? cfg.deliveryFeeCents : DEFAULT_DELIVERY_FEE_CENTS,
  } });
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

  let body: { items?: unknown; fulfillment?: string; active?: boolean; locale?: string; skipWeek?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.active !== "boolean") {
    return NextResponse.json({ error: "Suscripción inválida" }, { status: 400 });
  }
  if (body.active && body.skipWeek !== undefined && body.skipWeek !== null && body.skipWeek !== nextWeeklyRun().batchDate) {
    return NextResponse.json({ error: body.locale === "en" ? "Refresh to skip the next scheduled week." : "Actualiza para saltar la próxima semana programada." }, { status: 400 });
  }
  const active = body.active === true;
  const ref = adminDb().doc(`subscriptions/${decoded.uid}`);
  const existing = await ref.get();
  const now = Date.now();

  // A changed catalog must never prevent the customer from stopping renewal.
  // Pausing preserves the saved selection rather than silently dropping lines.
  if (!active) {
    await ref.set({ uid: decoded.uid, active: false, updatedAt: now, ...(existing.exists ? {} : { createdAt: now }) }, { merge: true });
    return NextResponse.json({ ok: true });
  }

  if (body.fulfillment !== "pickup" && body.fulfillment !== "delivery") {
    return NextResponse.json({ error: "Tipo de entrega inválido" }, { status: 400 });
  }
  const fulfillment = body.fulfillment;
  const locale = body.locale === "en" ? "en" : "es";
  const catalog = await getCatalogById();
  const { items, issue } = validateSubscriptionSelection(body.items ?? {}, Object.values(catalog), fulfillment);
  if (issue) {
    return NextResponse.json({ error: subscriptionIssueMessage(issue, locale), issue }, { status: 400 });
  }
  if (fulfillment === "delivery") {
    // Delivery needs a saved address (the cron uses it to build the order).
    const prof = (await adminDb().doc(`users/${decoded.uid}`).get()).data();
    if (!prof?.address?.line1) {
      const addressIssue: SubscriptionIssue = { code: "MISSING_ADDRESS" };
      return NextResponse.json({ error: subscriptionIssueMessage(addressIssue, locale), issue: addressIssue }, { status: 400 });
    }
    const resolved = await comprobarDireccion(textoDeDireccion(prof.address));
    const cfg = (await adminDb().doc("config/store").get()).data() ?? {};
    const areaIssue = deliveryAreaIssue(resolved, cfg) ?? (resolved?.precision !== "exacta" ? "DELIVERY_AREA_UNVERIFIED" : null);
    if (areaIssue) return NextResponse.json({ ...deliveryAreaResponse(areaIssue, locale, cfg), issue: { code: areaIssue } }, { status: deliveryAreaStatus(areaIssue) });
  }

  const update = {
    uid: decoded.uid,
    items,
    fulfillment,
    active,
    ...(body.skipWeek !== undefined ? { skipWeek: body.skipWeek } : {}),
    lastOrderIssue: null,
    lastOrderIssueAt: null,
    updatedAt: now,
    ...(existing.exists ? {} : { createdAt: now }),
  };
  // Replace the whole items map. Recursive merge would resurrect products
  // removed by the customer while still reporting that the save succeeded.
  await ref.set(update, { mergeFields: Object.keys(update) });

  return NextResponse.json({ ok: true });
}

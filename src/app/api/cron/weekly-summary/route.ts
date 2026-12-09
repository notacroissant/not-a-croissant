import { createHash } from "node:crypto";
import { weeklyServiceDate, isTimeSlot, isServiceDateValid } from "@/lib/serviceSchedule";
import { saveReservedOrder } from "@/lib/orderReservation";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { destinatariosDeAvisos } from "@/lib/correosServer";
import { sendAdminPush } from "@/lib/push";
import { sendEmail, subscriptionOrderEmail } from "@/lib/email";
import { deliverWeeklySummary, loadWeeklySummary, pushWeeklySummary } from "@/lib/weeklySummaryServer";
import type { WeeklySummary } from "@/lib/weeklySummary";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { lineTotalCents } from "@/lib/catalog";
import { nextOrderNum } from "@/lib/orderNum";
import { DEFAULT_DELIVERY_FEE_CENTS } from "@/lib/fees";
import { normalizeLocale } from "@/lib/i18n";
import { validateSubscriptionSelection, type SubscriptionIssue } from "@/lib/subscriptionRules";
import { newYorkDateInput } from "@/lib/format";
import type { OrderItem } from "@/lib/types";
import { comprobarDireccion, textoDeDireccion } from "@/lib/direccionServer";
import { deliveryAreaIssue } from "@/lib/deliveryArea";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Weekly digest for the previous complete Monday–Sunday in New York. Financial
 * amounts come from one read-only ledger snapshot, not mixed cash/order totals.
 *
 * Secured with CRON_SECRET like the cleanup cron (fail-closed).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const db = adminDb();
  const now = Date.now();
  let summary: WeeklySummary | null = null;
  let summaryDelivery: Awaited<ReturnType<typeof deliverWeeklySummary>> | null = null;
  let summaryFailed = false;
  try {
    summary = await loadWeeklySummary(now, db);
    summaryDelivery = await deliverWeeklySummary(summary, await destinatariosDeAvisos(), db);
    await pushWeeklySummary(summary, db).catch(() => console.error("[weekly-summary] push notice remains pending"));
  } catch {
    // A failed read must not turn into a zero-expense profit claim or prevent
    // the separate weekly subscription reservation pass from running.
    summaryFailed = true;
    console.error("[weekly-summary] report preparation failed");
  }

  // ── Weekly subscriptions → reserved orders for this week's batch ─────
  // Runs Mondays; pickup batches start Friday and delivery follows its calendar. The order is created
  // unpaid; delivery dates require staff confirmation before payment opens.
  // Existing unpaid weekly orders block renewal instead of accumulating orders.
  let subOrders = 0;
  try {
    const subsSnap = await db.collection("subscriptions").where("active", "==", true).get();
    if (subsSnap.size > 0) {
      const catalog = await getCatalogById();
      const cfg = ((await db.doc("config/store").get()).data() ?? {}) as Record<string, unknown>;
      const feeCents = typeof cfg.deliveryFeeCents === "number" ? cfg.deliveryFeeCents : DEFAULT_DELIVERY_FEE_CENTS;

      // Use the bakery's calendar even if this cron is retried near UTC midnight.
      // The batch remains anchored to Friday; eligibility below may skip a late run.
      const friday = new Date(`${newYorkDateInput(new Date(now))}T12:00:00Z`);
      friday.setUTCDate(friday.getUTCDate() + ((5 - friday.getUTCDay() + 7) % 7));
      const fridayStr = friday.toISOString().slice(0, 10);

      // Idempotency: skip users who already have this week's subscription order.
      const doneSnap = await db
        .collection("orders")
        .where("subscription", "==", true)
        .where("pickupDate", "==", fridayStr)
        .get();
      const scheduled = await db.collection("orders").where("subscriptionWeek", "==", fridayStr).get();
      const done = new Set([...doneSnap.docs, ...scheduled.docs].map((d) => d.data().userId as string));

      for (const sd of subsSnap.docs) {
        try {
          const sub = sd.data() as { uid: string; items?: Record<string, number>; fulfillment?: string; skipWeek?: string | null; timeSlot?: unknown; lastOrderIssue?: SubscriptionIssue | null };
          if (done.has(sub.uid) || sub.skipWeek === fridayStr) continue;
          const previous = await db.collection("orders").where("userId", "==", sub.uid).get();
          if (previous.docs.some(d => { const o = d.data(); return o.subscription === true && !o.cancelledAt && (o.paymentStatus === "pending" || o.paymentStatus === "failed"); })) {
            await sd.ref.set({ lastOrderIssue: { code: "UNPAID_ORDER" }, lastOrderIssueAt: now }, { merge: true });
            continue;
          }
          const prof = (await db.doc(`users/${sub.uid}`).get()).data();
          if (!prof?.email) {
            await sd.ref.set({ lastOrderIssue: { code: "MISSING_PROFILE" }, lastOrderIssueAt: now }, { merge: true });
            continue;
          }

          const fulfillment = sub.fulfillment === "delivery" ? "delivery" : "pickup";
          const selection = validateSubscriptionSelection(sub.items ?? {}, Object.values(catalog), fulfillment);
          const issue: SubscriptionIssue | null = selection.issue
            ?? (fulfillment === "delivery" && !prof.address?.line1 ? { code: "MISSING_ADDRESS" } : null);
          if (issue) {
            // Do not turn a saved selection into a partial or larger order when
            // the catalog changes. Keep the reason visible in My account.
            await sd.ref.set({ lastOrderIssue: issue, lastOrderIssueAt: now }, { merge: true });
            console.warn("[cron] subscription needs review", sd.id, issue.code);
            continue;
          }

          // Profiles can change after activation, including subscriptions saved
          // before coverage was restricted. Check again before reserving/sending.
          if (fulfillment === "delivery") {
            const resolved = await comprobarDireccion(textoDeDireccion(prof.address));
            const areaIssue = deliveryAreaIssue(resolved, cfg) ?? (resolved?.precision !== "exacta" ? "DELIVERY_AREA_UNVERIFIED" : null);
            if (areaIssue) {
              await sd.ref.set({ lastOrderIssue: { code: areaIssue }, lastOrderIssueAt: now }, { merge: true });
              continue;
            }
          }

          const orderItems: OrderItem[] = [];
          let itemsCents = 0;
          let dozens = 0;
          for (const [pid, qty] of Object.entries(selection.items)) {
            const p = catalog[pid];
            const line = lineTotalCents(p, qty);
            orderItems.push({ productId: pid, name: p.nameEs, emoji: p.emoji, unit: p.unit, qty, unitPriceCents: p.priceCents, lineTotalCents: line });
            itemsCents += line;
            dozens += p.dozenFactor * qty;
          }
          if (orderItems.length === 0) continue;

          const serviceDate = weeklyServiceDate(fridayStr, fulfillment, cfg,
            date => isServiceDateValid(date, fulfillment, cfg, Date.now()));
          if (!serviceDate) {
            console.warn("[cron] no service date for subscription", sd.id);
            await sd.ref.set({ lastOrderIssue: { code: "NO_SERVICE_DATE" }, lastOrderIssueAt: now }, { merge: true });
            void sendAdminPush("Suscripción sin fecha disponible", "No hay una fecha habilitada con las 24 horas de anticipación necesarias. Revisa el calendario antes de crear el pedido.", { url: "/app/admin?s=negocio#reparto", type: "order" });
            continue;
          }
          const timeSlot = fulfillment === "delivery" ? "morning" : isTimeSlot(sub.timeSlot) ? sub.timeSlot : null;
          const deliveryFeeCents = fulfillment === "delivery" ? feeCents : 0;
          const totalCents = itemsCents + deliveryFeeCents;
          const locale = normalizeLocale(prof.locale) ?? "es";
          const orderNum = await nextOrderNum();
          const batchId = createHash("sha256").update(`${fridayStr}:${sub.uid}`).digest("hex").slice(0, 32);
          const ref = db.collection("orders").doc(`weekly-${batchId}`);
          await saveReservedOrder(ref, {
            orderNum,
            userId: sub.uid,
            source: "app",
            subscription: true,
            subscriptionWeek: fridayStr,
            timeSlot,
            confirmedTimeSlot: null,
            locale,
            customerName: prof.name || prof.email,
            customerEmail: prof.email,
            customerPhone: prof.phone ?? null,
            items: orderItems,
            status: 0,
            fulfillment,
            pickupDate: serviceDate,
            confirmedDate: fulfillment === "delivery" ? null : serviceDate,
            dateConfirmedAt: fulfillment === "delivery" ? null : now,
            address: fulfillment === "delivery" ? prof.address : null,
            deliveryFeeCents,
            couponCode: null,
            discountCents: 0,
            totalCents,
            dozens: Math.round(dozens * 100) / 100,
            paymentMethod: "card",
            paymentStatus: "pending",
            stripePaymentIntentId: null,
            zelleProofUrl: null,
            zelleMarkedSentAt: null,
            adminNote: null,
            cancelledAt: null,
            notes: null,
            createdAt: now,
          });
          if (sub.lastOrderIssue) {
            await sd.ref.set({ lastOrderIssue: null, lastOrderIssueAt: null }, { merge: true })
              .catch(e => console.error("[cron] could not clear subscription review", sd.id, e));
          }
          const mail = subscriptionOrderEmail(orderNum, totalCents, ref.id, locale, fulfillment);
          await sendEmail({ orderId: ref.id, to: prof.email, ...mail });
          subOrders++;
        } catch (e) {
          console.error("[cron] subscription order failed", sd.id, e);
          await sd.ref.set({ lastOrderIssue: { code: "RESERVATION_FAILED" }, lastOrderIssueAt: now }, { merge: true }).catch(() => {});
        }
      }
    }
  } catch (e) {
    console.error("[cron] subscriptions pass failed", e);
  }

  const ok = !summaryFailed && (summaryDelivery?.pending ?? 0) === 0;
  return NextResponse.json({ ok, ...(summary ?? { accountingComplete: false, netCents: null, accountingNote: "No se pudo leer el libro; no se calculó el resultado semanal." }), summaryDelivery, subOrders }, { status: ok ? 200 : 503 });
}

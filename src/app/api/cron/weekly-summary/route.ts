import { createHash } from "node:crypto";
import { weeklyServiceDate, isTimeSlot } from "@/lib/serviceSchedule";
import { saveReservedOrder } from "@/lib/orderReservation";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { destinatariosDeAvisos } from "@/lib/correosServer";
import { totalIngresos } from "@/lib/ingresos";
import { sendAdminPush } from "@/lib/push";
import { sendEmail, weeklySummaryEmail, subscriptionOrderEmail } from "@/lib/email";
import { getCatalogById } from "@/lib/firebase/catalogServer";
import { lineTotalCents } from "@/lib/catalog";
import { nextOrderNum } from "@/lib/orderNum";
import { DEFAULT_DELIVERY_FEE_CENTS, totalStripeFeeCents } from "@/lib/fees";
import { normalizeLocale } from "@/lib/i18n";
import { validateSubscriptionSelection, type SubscriptionIssue } from "@/lib/subscriptionRules";
import { isPickupDateValid, newYorkDateInput } from "@/lib/format";
import type { Order, OrderItem } from "@/lib/types";

export const runtime = "nodejs";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Weekly digest (Vercel Cron): emails + pushes the obrador a summary of the last
 * 7 days — paid orders, revenue, top product, pending-to-collect, expenses and net.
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
  const cutoff = now - WEEK_MS;

  // Orders created in the last 7 days (single-field range is auto-indexed).
  const snap = await db.collection("orders").where("createdAt", ">=", cutoff).get();
  const orders = snap.docs.map((d) => d.data() as Order);

  const paymentSnap = await db.collection("orders").where("paidAt", ">=", cutoff).get();
  const paid = paymentSnap.docs.map(d => d.data() as Order).filter(o => o.paymentStatus === "paid" && !o.cancelledAt && (o.paidAt ?? 0) <= now);
  const paidCount = paid.length;
  // La MISMA cuenta que Ventas, no una copia. Aquí se sumaba `totalCents` a
  // secas, y con eso el correo se equivocaba dos veces en direcciones opuestas:
  // de menos porque no contaba las propinas, y de más porque no restaba los
  // reembolsos parciales. Una regla de dinero escrita en dos sitios acaba
  // diciendo dos cosas, y la que llega por correo un lunes por la mañana es la
  // que se cree.
  const revenueCents = totalIngresos(paid);
  const pendingCents = orders
    .filter((o) => o.paymentStatus === "pending" && !o.cancelledAt)
    .reduce((a, o) => a + (o.totalCents || 0), 0);

  // Top product by units sold among paid orders.
  const units: Record<string, { name: string; units: number }> = {};
  for (const o of paid) {
    for (const it of o.items ?? []) {
      const k = it.productId || it.name;
      if (!units[k]) units[k] = { name: it.name, units: 0 };
      units[k].units += it.qty;
    }
  }
  const top = Object.values(units).sort((a, b) => b.units - a.units)[0];
  const topProduct = top ? `${top.name} (${top.units} u)` : null;

  // Expenses in the last 7 days (date is yyyy-mm-dd; fetch recent and filter).
  const cutoffDate = new Date(cutoff).toISOString().slice(0, 10);
  const expSnap = await db.collection("expenses").orderBy("date", "desc").limit(300).get();
  const expenseCents = expSnap.docs
    .map((d) => d.data() as { date?: string; amountCents?: number })
    .filter((e) => typeof e.date === "string" && e.date >= cutoffDate)
    .reduce((a, e) => a + (Number(e.amountCents) || 0), 0);

  // Stripe's cut never lands in the expense list (it's deducted before the
  // payout), so the net has to subtract it or it overstates the week.
  const stripeFeeCents = totalStripeFeeCents(paid);
  const netCents = revenueCents - stripeFeeCents - expenseCents;

  const mail = weeklySummaryEmail({ paidCount, revenueCents, pendingCents, topProduct, expenseCents, netCents, stripeFeeCents });
  for (const to of await destinatariosDeAvisos()) await sendEmail({ to, ...mail });

  void sendAdminPush(
    `🥐 Resumen semanal · $${(revenueCents / 100).toFixed(0)}`,
    `${paidCount} pedidos · neto $${(netCents / 100).toFixed(0)}${topProduct ? ` · top ${topProduct}` : ""}`,
    { url: "/app/admin", type: "summary" }
  );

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
            date => isPickupDateValid(date, new Date(Date.now())));
          if (!serviceDate) {
            console.warn("[cron] no service date for subscription", sd.id);
            await sd.ref.set({ lastOrderIssue: { code: "NO_SERVICE_DATE" }, lastOrderIssueAt: now }, { merge: true });
            void sendAdminPush("Suscripción sin fecha disponible", "No hay una fecha habilitada con 24 horas antes del inicio del día en Nueva York. Revisa el calendario antes de crear el pedido.", { url: "/app/admin?s=negocio#reparto", type: "order" });
            continue;
          }
          const timeSlot = isTimeSlot(sub.timeSlot) ? sub.timeSlot : null;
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

  return NextResponse.json({ ok: true, paidCount, revenueCents, pendingCents, stripeFeeCents, expenseCents, netCents, topProduct, subOrders });
}

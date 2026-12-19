import { dispatchPendingWhatsapp } from "@/lib/orderWhatsapp";
import { expireFunnelSessions } from "@/lib/funnelServer";
import { dispatchOrderEmail, retryOrderEmails } from "@/lib/orderEmailEvents";
import { sendOrderNotification } from "@/lib/orderNotifications";
import { runBackup } from "@/lib/backupServer";
import { expireLegacyUploads } from "@/lib/expiredUploads";
import { expireZelleUploadGrants } from "@/lib/zelleUploadGrantCleanup";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { sendEmail, paymentReminderEmail } from "@/lib/email";
import type { Locale } from "@/lib/i18n";
import { cancelOrderAndRestoreStock, canExpireUnpaidOrder } from "@/lib/stock";
import { reconciliarEntregasDesde, sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
import { kitchenDate } from "@/lib/kitchen";

export const runtime = "nodejs";
export const maxDuration = 300;

// Abandoned unpaid pickup orders older than this get auto-cancelled.
const ABANDON_MS = 48 * 60 * 60 * 1000;
// Unpaid orders older than this get ONE payment-reminder email first.
const REMIND_MS = 24 * 60 * 60 * 1000;

/**
 * Daily maintenance (Vercel Cron), three jobs in one run:
 *  1. REMIND — one payment-reminder email for unpaid orders:
 *     pickups >24h old (before the 48h auto-cancel), and confirmed-date
 *     deliveries unpaid >24h after confirmation. Sent once per order
 *     (paymentReminderAt), never to orders with a Zelle proof pending review.
 *  2. CANCEL — abandoned unpaid pickups older than 48h (conservative: never
 *     paid/cancelled/advanced orders, deliveries, or proof-uploaded orders).
 *  3. BACKUP — dump key collections to Storage as
 *     backups/backup-YYYY-MM-DD-<aleatorio>.json (best-effort; pruned after 30
 *     days). Va a FIREBASE_BACKUP_BUCKET si está puesto; si no, al bucket de
 *     siempre, donde una regla explícita lo tapa.
 *
 * Secured with CRON_SECRET (fail-closed).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const backup = await runBackup();
  const now = Date.now();
  const db = adminDb();
  const expiredUploads = await expireLegacyUploads(now);
  const expiredReceiptGrants = await expireZelleUploadGrants(now).catch(() => { console.error("[zelle-grants] cleanup unavailable"); return null; });
  const expiredFunnelSessions = await expireFunnelSessions(now).catch(() => { console.error("[analytics] session cleanup unavailable"); return null; });

  // status == 0 is a single-field (auto-indexed) filter that bounds the read;
  // the rest of the criteria is applied in code. Unpaid orders live at status 0
  // (the obrador only advances after payment), so this covers reminders too.
  const snap = await db.collection("orders").where("status", "==", 0).get();

  // ── 1. Payment reminders (once per order) ──────────────────────────
  const remindable = snap.docs
    .filter((d) => {
      const o = d.data();
      if (o.paymentStatus === "paid" || o.cancelledAt || o.zelleProofUrl || o.stripeInvoiceId) return false;
      if (o.paymentReminderAt || !o.customerEmail) return false;
      if (o.fulfillment === "pickup") {
        // Remind in the 24–48h window; older ones are being cancelled below.
        return typeof o.createdAt === "number" && o.createdAt < now - REMIND_MS && o.createdAt >= now - ABANDON_MS;
      }
      // Delivery: only once the date is confirmed (that's when payment opens).
      return Boolean(o.confirmedDate) && typeof o.dateConfirmedAt === "number" && o.dateConfirmedAt < now - REMIND_MS;
    })
    .slice(0, 100); // safety cap per run

  let reminded = 0;
  for (const d of remindable) {
    const o = d.data();
    const kind = o.fulfillment === "pickup" ? ("pickup-expiring" as const) : ("delivery-ready" as const);
    const mail = paymentReminderEmail(o.orderNum, o.totalCents, d.id, kind, (o.locale as Locale) ?? "es");
    const [sent] = await Promise.all([
      sendEmail({ orderId: d.id, to: o.customerEmail, ...mail }),
      sendOrderNotification(d.id, "payment-reminder"),
    ]);
    if (sent) {
      await d.ref.update({ paymentReminderAt: now });
      reminded++;
    }
  }

  // ── 2. Cancel abandoned unpaid pickups (>48h) ──────────────────────
  const cutoff = now - ABANDON_MS;
  const stale = snap.docs.filter(d => canExpireUnpaidOrder(d.data(), cutoff));

  // The scan only supplies candidates. Recheck payment, proof, status and age
  // in the same transaction that cancels and returns the reservation.
  let cancelled = 0;
  for (const d of stale) {
    const result = await cancelOrderAndRestoreStock(d.id, {
      canCancel: order => canExpireUnpaidOrder(order, cutoff), now,
      internalNote: "Cancelado automáticamente por falta de pago",
      notifyExpiry: true,
    });
    if (result.state === "cancelled") {
      cancelled++;
      sincronizarEntregaEnSegundoPlano(result.order);
      await dispatchOrderEmail(d.id, "unpaid-expired");
    }
  }

  const emailRetries = await retryOrderEmails();
  try {
    const { expireDeliveryPhotos } = await import("@/lib/deliveryPhotoServer");
    await expireDeliveryPhotos(now);
  } catch { console.error("[cleanup] delivery photo cleanup unavailable"); }
  await Promise.all([dispatchPendingWhatsapp(), reconciliarEntregasDesde(kitchenDate(new Date(now)))]);
  return NextResponse.json({ ok: backup.state !== "error", reminded, cancelled, expiredUploads, expiredReceiptGrants, expiredFunnelSessions, emailRetries, backup: backup.state }, { status: backup.state === "error" ? 503 : 200 });
}




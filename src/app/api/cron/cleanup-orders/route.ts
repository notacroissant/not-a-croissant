import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { adminBucket, adminDb } from "@/lib/firebase/admin";
import { sendEmail, paymentReminderEmail } from "@/lib/email";
import type { Locale } from "@/lib/i18n";
import type { OrderItem } from "@/lib/types";
import { devolverStock } from "@/lib/stock";
import { guardarNotaInterna } from "@/lib/notaInterna";

export const runtime = "nodejs";

// Abandoned unpaid pickup orders older than this get auto-cancelled.
const ABANDON_MS = 48 * 60 * 60 * 1000;
// Unpaid orders older than this get ONE payment-reminder email first.
const REMIND_MS = 24 * 60 * 60 * 1000;
// Daily JSON backups kept this long in Storage.
const BACKUP_KEEP_DAYS = 30;
const BACKUP_COLLECTIONS = [
  "orders",
  "users",
  "products",
  "coupons",
  "expenses",
  "customerMeta",
  "subscribers",
  "config",
  "subscriptions",
];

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

  const now = Date.now();
  const db = adminDb();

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
    void sendEmail({ to: o.customerEmail, ...mail });
    await d.ref.update({ paymentReminderAt: now });
    reminded++;
  }

  // ── 2. Cancel abandoned unpaid pickups (>48h) ──────────────────────
  const cutoff = now - ABANDON_MS;
  const stale = snap.docs.filter((d) => {
    const o = d.data();
    return (
      // Pickups + subscription orders (any fulfillment) auto-expire; hand-made
      // delivery reservations keep waiting for the obrador as before.
      (o.fulfillment === "pickup" || o.subscription === true) &&
      o.paymentStatus !== "paid" &&
      !o.cancelledAt &&
      !o.zelleProofUrl &&
      // Stripe invoices have their own due dates and reminders (often over 48h).
      !o.stripeInvoiceId &&
      typeof o.createdAt === "number" &&
      o.createdAt < cutoff
    );
  });

  // Lo que esos pedidos tenían apartado vuelve a la mesa. El cron cancelaba sin
  // devolver nada, así que cada abandono se comía stock para siempre.
  for (const d of stale) await devolverStock(d.data()?.items as OrderItem[] | undefined);

  // Firestore batches cap at 500 writes; chunk to be safe.
  let cancelled = 0;
  for (let i = 0; i < stale.length; i += 400) {
    const batch = db.batch();
    for (const d of stale.slice(i, i + 400)) {
      batch.update(d.ref, { cancelledAt: Date.now() });
      // La nota va aparte, donde el cliente no la lee (ver notaInterna.ts).
      void guardarNotaInterna(d.id, "Cancelado automáticamente por falta de pago");
      cancelled++;
    }
    await batch.commit();
  }

  // ── 3. Daily JSON backup to Storage (best-effort) ──────────────────
  let backup = "ok";
  try {
    const dump: Record<string, unknown[]> = {};
    for (const name of BACKUP_COLLECTIONS) {
      const cSnap = await db.collection(name).get();
      dump[name] = cSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    }
    const bucket = adminBucket(process.env.FIREBASE_BACKUP_BUCKET);
    const day = new Date().toISOString().slice(0, 10);
    /**
     * El nombre lleva un sufijo al azar, y no sólo la fecha.
     *
     * Este fichero es la base entera —pedidos con nombre, teléfono, dirección y
     * total de cada cliente, la lista de suscriptores, las notas internas— y
     * hasta ahora se llamaba `backups/backup-2026-08-25.json`: una ruta que se
     * escribe a mano sabiendo únicamente qué día es. Lo único que lo tapaba era
     * la regla comodín del bucket, así que con las reglas sin publicar bastaba
     * con pedirlo. Ahora hay una regla explícita para `backups/` (ver
     * storage.rules), el nombre no se adivina, y con FIREBASE_BACKUP_BUCKET
     * puesto ni siquiera vive en el bucket que sirve las fotos de la tienda.
     */
    const sufijo = randomBytes(12).toString("hex");
    await bucket.file(`backups/backup-${day}-${sufijo}.json`).save(JSON.stringify({ createdAt: now, data: dump }), {
      contentType: "application/json",
    });
    // Prune old backups by filename date.
    const [files] = await bucket.getFiles({ prefix: "backups/backup-" });
    const keepAfter = now - BACKUP_KEEP_DAYS * 24 * 60 * 60 * 1000;
    for (const f of files) {
      const m = f.name.match(/backup-(\d{4}-\d{2}-\d{2})/);
      if (m && new Date(m[1] + "T00:00:00Z").getTime() < keepAfter) {
        await f.delete().catch(() => {});
      }
    }
  } catch (e) {
    console.error("[cron] backup failed", e);
    backup = "error";
  }

  return NextResponse.json({ ok: true, reminded, cancelled, backup });
}


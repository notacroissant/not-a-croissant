import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";

// Abandoned unpaid pickup orders older than this get auto-cancelled.
const ABANDON_MS = 48 * 60 * 60 * 1000;

/**
 * Daily cleanup (Vercel Cron): cancel PICKUP orders that were never paid and
 * abandoned. Conservative on purpose — it never touches:
 *   - paid or already-cancelled orders,
 *   - delivery orders (coordinated by hand; reservations are pending on purpose),
 *   - orders the obrador already advanced (status > 0),
 *   - orders with a Zelle proof (awaiting our verification, not abandoned).
 *
 * Secured with CRON_SECRET: Vercel attaches `Authorization: Bearer <CRON_SECRET>`
 * to cron invocations. Without a matching secret the endpoint refuses (fail-closed).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const cutoff = Date.now() - ABANDON_MS;
  const db = adminDb();

  // status == 0 is a single-field (auto-indexed) filter that bounds the read;
  // the rest of the criteria is applied in code.
  const snap = await db.collection("orders").where("status", "==", 0).get();

  const stale = snap.docs.filter((d) => {
    const o = d.data();
    return (
      o.fulfillment === "pickup" &&
      o.paymentStatus !== "paid" &&
      !o.cancelledAt &&
      !o.zelleProofUrl &&
      typeof o.createdAt === "number" &&
      o.createdAt < cutoff
    );
  });

  // Firestore batches cap at 500 writes; chunk to be safe.
  let cancelled = 0;
  for (let i = 0; i < stale.length; i += 400) {
    const batch = db.batch();
    for (const d of stale.slice(i, i + 400)) {
      batch.update(d.ref, {
        cancelledAt: Date.now(),
        adminNote: "Cancelado automáticamente por falta de pago",
      });
      cancelled++;
    }
    await batch.commit();
  }

  return NextResponse.json({ ok: true, cancelled });
}

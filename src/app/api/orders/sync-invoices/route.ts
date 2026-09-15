import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { actorFrom } from "@/lib/audit";
import { INVOICE_SYNC_BATCH, invoiceNeedsSync } from "@/lib/invoiceSync";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { syncStripeInvoice } from "@/lib/stripeInvoiceSync";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Reconcile saved invoice IDs only. This never creates or charges an invoice. */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  let ids: string[];
  try {
    const body = await req.json();
    if (!Array.isArray(body?.orderIds) || !body.orderIds.length || body.orderIds.length > INVOICE_SYNC_BATCH || body.orderIds.some((id: unknown) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id))) throw new Error();
    ids = [...new Set<string>(body.orderIds)];
  } catch { return NextResponse.json({ error: "Pedidos inválidos" }, { status: 400 }); }
  const db = adminDb();
  const [role, ...snaps] = await db.getAll(db.doc(`users/${decoded.uid}`), ...ids.map(id => db.doc(`orders/${id}`)));
  const admin = role.data()?.role === "admin";
  if (snaps.some(s => !s.exists || (!admin && s.data()?.userId !== decoded.uid))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const limit = await rateLimit(`invoice-sync:${decoded.uid}`, 30, 60_000);
  if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  const orders = snaps.map(s => ({ ...s.data(), id: s.id }) as Order).filter(invoiceNeedsSync);
  const results: { orderId: string; paid?: boolean; error?: boolean; skipped?: boolean }[] = [];
  // Five concurrent reads keep a batch bounded without making every order wait in a queue.
  for (let i = 0; i < orders.length; i += 5) {
    const batch = await Promise.all(orders.slice(i, i + 5).map(async order => {
      if ((order.stripeInvoiceCheckedAt ?? 0) > Date.now() - 30_000) return { orderId: order.id, skipped: true };
      try {
        const result = await syncStripeInvoice(order.stripeInvoiceId!, { orderId: order.id, actor: actorFrom(decoded) });
        return { orderId: order.id, paid: result.paid };
      } catch (e) {
        console.error("[invoice-sync] Stripe lookup failed", order.id, (e as Error).message);
        return { orderId: order.id, error: true };
      }
    }));
    results.push(...batch);
  }
  return NextResponse.json({ ok: !results.some(r => r.error), results });
}

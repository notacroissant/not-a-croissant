import { NextResponse } from "next/server";
import { adminDb, adminEmails } from "@/lib/firebase/admin";
import { sendAdminPush } from "@/lib/push";
import { sendEmail, weeklySummaryEmail } from "@/lib/email";
import type { Order } from "@/lib/types";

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

  const paid = orders.filter((o) => o.paymentStatus === "paid" && !o.cancelledAt);
  const paidCount = paid.length;
  const revenueCents = paid.reduce((a, o) => a + (o.totalCents || 0), 0);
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

  const netCents = revenueCents - expenseCents;

  const mail = weeklySummaryEmail({ paidCount, revenueCents, pendingCents, topProduct, expenseCents, netCents });
  for (const to of adminEmails()) void sendEmail({ to, ...mail });

  void sendAdminPush(
    `🥐 Resumen semanal · $${(revenueCents / 100).toFixed(0)}`,
    `${paidCount} pedidos · neto $${(netCents / 100).toFixed(0)}${topProduct ? ` · top ${topProduct}` : ""}`,
    { url: "/app/admin", type: "summary" }
  );

  return NextResponse.json({ ok: true, paidCount, revenueCents, pendingCents, expenseCents, netCents, topProduct });
}

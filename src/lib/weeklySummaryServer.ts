import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Firestore, Query, Transaction } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";
import type { LedgerAccount, LedgerEntry, LedgerIssue } from "./accounting";
import type { Expense, Order } from "./types";
import { calculateWeeklySummary, weeklySummaryDeliveryKey, weeklySummaryPeriod, type WeeklySummary, type WeeklySummaryConfig } from "./weeklySummary";
import { sendEmail, weeklySummaryEmail } from "./email";
import { namedEmailId } from "./emailDelivery";
import { sendAdminPush } from "./push";

const READ_LIMIT = 20_000;

async function readRows<T>(tx: Transaction, query: Query): Promise<{ rows: T[]; complete: boolean }> {
  const snap = await tx.get(query.limit(READ_LIMIT + 1));
  return { rows: snap.docs.slice(0, READ_LIMIT).map(doc => ({ ...doc.data(), id: doc.id }) as T), complete: snap.size <= READ_LIMIT };
}

/** Never initialize, synchronize or otherwise mutate accounting from a digest.
 * A consistent read sees a correction's original + reversal + replacement
 * together, and an in-progress import remains explicitly incomplete. */
export async function loadWeeklySummary(now: number, db: Firestore = adminDb()): Promise<WeeklySummary> {
  const period = weeklySummaryPeriod(now);
  return db.runTransaction(async tx => {
    const config = (await tx.get(db.doc("accountingConfig/main"))).data() as WeeklySummaryConfig | undefined;
    const accounts = await readRows<LedgerAccount>(tx, db.collection("accountingAccounts"));
    const entries = await readRows<LedgerEntry>(tx, db.collection("accountingEntries")
      .select("date", "kind", "origin", "sourceKey", "lines", "reversalOf", "reversedBy"));
    const orders = await readRows<Order>(tx, db.collection("orders")
      .select("paidAt", "paymentStatus", "cancelledAt", "createdAt", "totalCents", "items",
        "userId", "customerEmail", "customerPhone", "adminNote", "refundedCents", "chargedCents", "tipCents", "prepaidPlan"));
    const legacy = await readRows<Expense>(tx, db.collection("expenses").select("date", "amountCents"));
    const issues = await tx.get(db.collection("accountingIssues").where("blocking", "==", true).limit(1));
    const drafts = await readRows<{ invoice?: { date?: string } }>(tx, db.collection("accountingInvoiceDrafts")
      .where("status", "in", ["reading", "review", "failed"]).select("invoice.date"));
    return calculateWeeklySummary({ config: config ?? null, accounts: accounts.rows, entries: entries.rows, orders: orders.rows,
      legacyExpenses: legacy.rows, issues: issues.docs.map(doc => doc.data() as LedgerIssue),
      pendingInvoiceDates: drafts.rows.map(draft => draft.invoice?.date ?? null),
      readsComplete: [accounts, entries, orders, legacy, drafts].every(read => read.complete) }, period);
  }, { readOnly: true });
}

/** Email delivery owns its lease and idempotency key. There is intentionally no
 * whole-run "done" flag: a failed recipient remains recoverable on the next
 * cron invocation while already accepted recipients cannot get duplicates. */
export async function deliverWeeklySummary(summary: WeeklySummary, recipients: string[], db: Firestore = adminDb()) {
  const addresses = [...new Set(recipients.map(address => address.trim().toLowerCase()).filter(Boolean))];
  const mail = weeklySummaryEmail(summary);
  let accepted = 0, disabled = 0, pending = 0;
  for (const to of addresses) {
    const dedupeKey = weeklySummaryDeliveryKey(summary, to);
    try {
      if (await sendEmail({ to, dedupeKey, ...mail })) accepted++;
      else {
        const status = (await db.doc(`emailDeliveries/${namedEmailId(undefined, dedupeKey)}`).get()).data()?.status;
        if (status === "disabled") disabled++;
        else pending++;
      }
    } catch {
      pending++;
      console.error("[weekly-summary] recipient delivery remains pending");
    }
  }
  return { recipients: addresses.length, accepted, disabled, pending };
}

/** Push is a secondary, best-effort notice. Its lease is separate from email:
 * an interrupted push cannot block recovery of any recipient's report. */
export async function pushWeeklySummary(summary: WeeklySummary, db: Firestore = adminDb()) {
  const id = createHash("sha256").update(`weekly-summary:${summary.periodStart}:${summary.periodEnd}`).digest("hex");
  const ref = db.doc(`weeklySummaryDispatches/${id}`), attempt = randomUUID(), now = Date.now();
  const claimed = await db.runTransaction(async tx => {
    const saved = (await tx.get(ref)).data();
    if (saved?.pushAttemptedAt || (saved?.leaseUntil ?? 0) > now) return false;
    tx.set(ref, { periodStart: summary.periodStart, periodEnd: summary.periodEnd, attempt, leaseUntil: now + 90_000 }, { merge: true });
    return true;
  });
  if (!claimed) return;
  const amount = (value: number) => `$${(value / 100).toFixed(2)}`;
  await sendAdminPush(`🥐 Resumen semanal · ${summary.periodStart} a ${summary.periodEnd}`,
    summary.accountingComplete && summary.netCents !== null
      ? `${summary.paidCount} pedidos cobrados · resultado registrado ${amount(summary.netCents)}`
      : "Contabilidad incompleta. Revisa la sincronización y los gastos; todavía no hay un resultado confirmado.",
    { url: "/app/admin?s=contabilidad", type: "summary" });
  await db.runTransaction(async tx => {
    if ((await tx.get(ref)).data()?.attempt !== attempt) return;
    tx.update(ref, { pushAttemptedAt: Date.now(), leaseUntil: 0 });
  });
}

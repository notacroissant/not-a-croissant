import { invoiceMathErrors } from "./invoiceChecks";
import { rememberInvoiceItems } from "./invoiceMemory";
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Firestore, Transaction } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";
import { stripe } from "./stripe";
import { auditLog } from "./audit";
import { ACCOUNT_TYPES, DEFAULT_ACCOUNTS, defaultLedgerConfig, dayStart, entryMovement, ledgerToday, makeSimpleLines, orderReceivable, reverseLines, signedLine, validLedgerDate, validLines, validateSimpleAccounts, type AccountingData, type Bill, type EntryKind, type LedgerAccount, type LedgerConfig, type LedgerEntry, type LedgerIssue, type StatementRow } from "./accounting";
import { onlineOrder, processorReceipt, projectCancellation, projectExpense, projectOrder, projectRefund, projectStripe, type CancellationAudit, type Projection, type SourceEntry } from "./accountingSources";
import { invoiceIdentity, validatePurchaseInvoice, type InvoiceDraft, type InvoiceRecordRef, type PurchaseInvoice } from "./purchaseInvoice";
import { canCorrectInvoice, invoiceCorrectionLineMap } from "./invoiceCorrections";
import { ingredientCost, type BaseUnit, type IngredientLink } from "./ingredientCosts";
import { packagingPurchaseCost, type PackagingLink } from "./packagingCosts";
import type { Expense, Order } from "./types";
import { newYorkDateTime, paymentDate } from "./paymentDate";
import { STRIPE_HOLD } from "./accounting";
import { matchedHolds, type HoldCandidate } from "./stripeHolds";
import { parsePrivateReceipt } from "./receiptRef";
import { AccountingReceiptError, assertPrivateInvoiceReceipt, assertPrivateReceipt } from "./accountingReceiptServer";

type Actor = { uid: string; email?: string };
type Config = LedgerConfig & { syncToken?: string | null; syncUntil?: number; complete?: boolean; stripeReadAt?: number };
type Body = Record<string, unknown>;
type MutationResult = { id?: string; preservedCostLinks?: number; costLinksToReview?: number };
const LIMIT = 20_000;
export class AccountingError extends Error { constructor(message: string, public status = 400) { super(message); } }
function fail(message: string, status = 400): never { throw new AccountingError(message, status); }
export const ledgerHash = (v: string) => createHash("sha256").update(v).digest("hex");
const sourceFingerprint = (e: SourceEntry | null) => ledgerHash(JSON.stringify(e ? { date: e.date, description: e.description, kind: e.kind, origin: e.origin, sourceKey: e.sourceKey || "", reference: e.reference || "", contact: e.contact || "", receiptUrl: e.receiptUrl || null, lines: e.lines.map(l => [l.accountId, l.debit, l.credit]) } : null));
const clean = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const configRef = (db: Firestore) => db.doc("accountingConfig/main");
const short = (v: unknown, max = 300) => typeof v === "string" ? v.trim().slice(0, max) : "";
const amount = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 1_000_000_000 ? v : fail("Indica un importe mayor que cero, con hasta dos decimales.");
const idOf = (v: unknown) => typeof v === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(v) ? v : fail("Identificador inválido.");
async function receipt(v: unknown, tx: Transaction, db: Firestore, actorUid: string): Promise<string | null> {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || parsePrivateReceipt(v)?.kind !== "receipt")
    return fail("Sube el comprobante desde este formulario. Si tenías una versión anterior abierta, actualiza y vuelve a adjuntar el archivo.");
  try { await assertPrivateReceipt(tx, db, v, actorUid); }
  catch (e) { if (e instanceof AccountingReceiptError) return fail(e.message, e.status); throw e; }
  return v;
}
function openDate(v: unknown, c: Config): string {
  if (!validLedgerDate(v) || v > ledgerToday()) return fail("La fecha debe ser válida y no estar en el futuro.");
  if (v < c.startDate) return fail(`El libro comienza el ${c.startDate}.`);
  if (c.closedThrough && v <= c.closedThrough) return fail(`El período está cerrado hasta el ${c.closedThrough}. Reábrelo para corregirlo.`, 409);
  return v;
}
function unlocked(c: Config) { if ((c.syncUntil || 0) > Date.now()) fail("Se están sincronizando los cobros. Espera a que termine e inténtalo de nuevo.", 409); }
async function rows<T>(db: Firestore, name: string): Promise<{ data: T[]; complete: boolean }> {
  const snap = await db.collection(name).limit(LIMIT + 1).get();
  return { data: snap.docs.slice(0, LIMIT).map(d => ({ ...d.data(), id: d.id }) as T), complete: snap.size <= LIMIT };
}
export async function initializeLedger(db = adminDb()) {
  await db.runTransaction(async tx => {
    const ref = configRef(db), snap = await tx.get(ref); if (snap.exists) return;
    for (const a of DEFAULT_ACCOUNTS) tx.create(db.doc(`accountingAccounts/${a.id}`), a);
    tx.create(ref, { ...defaultLedgerConfig(), complete: false });
  });
}
type StoredIssue = LedgerIssue & {
  review?: { at: number; by: string; signature: string };
  projectionVersion?: string;
};

// Acknowledging a warning never changes its blocking status. An order may
// change financially without changing the text of its warning.
function issueSignature(issue: LedgerIssue, order?: Order) {
  return ledgerHash(JSON.stringify([issue.id, issue.sourceKey, issue.message, issue.orderId, issue.blocking,
    order && [order.paymentStatus, order.paymentMethod, order.totalCents, order.chargedCents,
      order.tipCents, order.refundedCents, order.paidAt, order.cancelledAt, order.stripePaymentIntentId,
      order.stripeInvoiceId, order.stripeInvoiceStatus, order.stripeInvoicePaymentSource, order.stripeInvoicePaymentIntentId]]));
}

function issueView(doc: FirebaseFirestore.DocumentSnapshot, orders: Map<string, Order>): LedgerIssue {
  const item = doc.data() as StoredIssue;
  const issue = { id: doc.id, message: item.message, sourceKey: item.sourceKey, orderId: item.orderId, blocking: item.blocking };
  const signature = issueSignature(issue, item.orderId ? orders.get(item.orderId) : undefined);
  return { ...issue, reviewVersion: ledgerHash(JSON.stringify([signature, doc.updateTime!.seconds, doc.updateTime!.nanoseconds])),
    ...(item.review?.signature === signature ? { reviewedAt: item.review.at } : {}) };
}

async function changeIssueReview(tx: Transaction, db: Firestore, body: Body, actor: Actor) {
  const items = body.items;
  if (!Array.isArray(items) || !items.length || items.length > 100 || typeof body.reviewed !== "boolean")
    fail("Selecciona entre 1 y 100 avisos.");
  const ids = items.map(item => idOf(item?.id));
  if (new Set(ids).size !== ids.length) fail("Hay avisos repetidos.");
  const docs = await tx.getAll(...ids.map(id => db.collection("accountingIssues").doc(id)));
  const orderIds = new Set(docs.map(doc => doc.data()?.orderId).filter(Boolean));
  const orders = new Map<string, Order>();
  if (orderIds.size) {
    const linked = await tx.getAll(...Array.from(orderIds, id => db.collection("orders").doc(idOf(id))));
    for (const order of linked) if (order.exists) orders.set(order.id, order.data() as Order);
  }
  const at = Date.now();
  const changes = docs.map((doc, index) => {
    if (!doc.exists) fail("Los avisos cambiaron. Actualiza el libro.", 409);
    const issue = issueView(doc, orders);
    if (issue.reviewVersion !== items[index].reviewVersion || !!issue.reviewedAt === body.reviewed)
      fail("Los avisos cambiaron. Actualiza el libro.", 409);
    const signature = issueSignature(issue, issue.orderId ? orders.get(issue.orderId) : undefined);
    return { ref: doc.ref, signature };
  });
  return { ids, write: () => {
    for (const { ref, signature } of changes)
      tx.update(ref, { review: body.reviewed ? { at, by: actor.uid, signature } : null });
  } };
}

export async function accountingData(db = adminDb()): Promise<AccountingData> {
  await initializeLedger(db);
  const [c, accounts, entries, bills, statements, issues, orders, drafts] = await Promise.all([
    configRef(db).get(), rows<LedgerAccount>(db, "accountingAccounts"), rows<LedgerEntry>(db, "accountingEntries"), rows<Bill>(db, "accountingBills"), rows<StatementRow>(db, "accountingStatements"), db.collection("accountingIssues").limit(LIMIT + 1).get(), rows<Order>(db, "orders"), db.collection("accountingInvoiceDrafts").where("status", "in", ["reading", "review", "failed"]).limit(100).get(),
  ]);
  const config = c.data() as Config;
  const orderMap = new Map(orders.data.map(order => [order.id, order]));
  const issueRows = issues.docs.slice(0, LIMIT).map(doc => issueView(doc, orderMap));
  return { invoiceDrafts: drafts.docs.map(d => ({ ...d.data(), id: d.id }) as InvoiceDraft).sort((a, b) => b.createdAt - a.createdAt), config: { balanceReferences: config.balanceReferences, startDate: config.startDate, closedThrough: config.closedThrough, revision: config.revision, lastSyncAt: config.lastSyncAt || 0, lastSyncError: config.lastSyncError || null, bankAccount: config.bankAccount, cashAccount: config.cashAccount, stripeAccount: config.stripeAccount }, accounts: accounts.data.sort((a, b) => a.code.localeCompare(b.code)), entries: entries.data.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt), bills: bills.data, statements: statements.data.sort((a, b) => b.date.localeCompare(a.date)), issues: issueRows, receivables: orders.data.map(orderReceivable).filter((r): r is NonNullable<typeof r> => r !== null), complete: config.complete === true && issues.size <= LIMIT && [accounts, entries, bills, statements, orders].every(r => r.complete), receivablesComplete: orders.complete, purchaseSourcesComplete: accounts.complete && entries.complete && bills.complete };
}

/** Monetary rows are immutable. A correction appends a reversing row, preserving
 * both the original evidence and the author, rather than rewriting history. */
async function applySource(db: Firestore, projection: Projection, accounts: LedgerAccount[], token: string, order?: Order) {
  const headRef = db.doc(`accountingSources/${ledgerHash(projection.key)}`), issueRef = db.doc(`accountingIssues/${ledgerHash(projection.key)}`);
  await db.runTransaction(async tx => {
    const [cfg, hs, existing] = await tx.getAll(configRef(db), headRef, issueRef), c = cfg.data() as Config, head = hs.data();
    if (c.syncToken !== token) fail("La sincronización cambió; vuelve a actualizar.", 409);
    const oldRef = head?.entryId ? db.doc(`accountingEntries/${head.entryId}`) : null;
    const old = oldRef ? (await tx.get(oldRef)).data() as LedgerEntry | undefined : undefined;
    let entry = projection.entry;
    const classification = head?.classification as string | undefined;
    if (entry && classification) entry = { ...entry, lines: entry.lines.map(l => l.accountId === "unassigned" ? { ...l, accountId: classification } : l) };
    const issues = classification && entry ? projection.issues.filter(i => !i.message.includes("cuenta") && !i.message.includes("contrapartida")) : projection.issues;
    const setIssue = (message: string) => {
      const prior = existing.data() as StoredIssue | undefined;
      const next = { id: issueRef.id, message, sourceKey: projection.key, orderId: projection.issues[0]?.orderId, blocking: true };
      const projectionVersion = sourceFingerprint(entry);
      const unchanged = prior?.projectionVersion ? prior.projectionVersion === projectionVersion
        : projection.preserve || !entry && !head?.entryId || head?.fingerprint === projectionVersion;
      const keep = unchanged && prior?.review?.signature === issueSignature(next, next.orderId ? order : undefined);
      tx.set(issueRef, clean({ ...next, projectionVersion, ...(keep ? { review: prior.review } : {}) }));
    };
    if (projection.preserve) { setIssue(issues.map(i => i.message).join(" ")); return; }
    if (entry && !validLines(entry.lines, accounts)) { setIssue(`Revisa ${projection.key}: el movimiento no cuadra o usa una cuenta inexistente.`); return; }
    const fingerprint = sourceFingerprint(entry);
    if (fingerprint !== head?.fingerprint) {
      if (c.closedThrough && ((old && old.date <= c.closedThrough) || (entry && entry.date <= c.closedThrough))) { setIssue(`Cambió ${projection.key} dentro de un período cerrado. Reabre el período para incorporar la corrección.`); return; }
      const revision = (Number(head?.revision) || 0) + 1;
      const newId = `${ledgerHash(projection.key)}-${revision}`;
      const matches = old ? await tx.get(db.collection("accountingMatches").where("entryId", "==", old.id)) : null;
      if (old && oldRef) {
        const reverseId = `${newId}-reverse`;
        tx.create(db.doc(`accountingEntries/${reverseId}`), clean({ ...old, id: reverseId, kind: "reversal", origin: "system", description: `Corrección · ${old.description}`, lines: reverseLines(old.lines), reversalOf: old.id, reversedBy: null, createdAt: Date.now(), createdBy: "sync" }));
        tx.update(oldRef, { reversedBy: reverseId });
        for (const match of matches?.docs || []) { tx.delete(match.ref); tx.update(db.doc(`accountingStatements/${match.data().rowId}`), { status: "pending", entryId: null, reason: "El asiento cambió en su origen. Vuelve a conciliarlo." }); }
      }
      if (entry) tx.create(db.doc(`accountingEntries/${newId}`), clean({ ...entry, id: newId, createdAt: Date.now(), createdBy: "sync", fingerprint }));
      tx.set(headRef, { key: projection.key, fingerprint, entryId: entry ? newId : null, revision, ...(classification ? { classification } : {}), ...(projection.receiptId ? { receiptId: projection.receiptId } : {}) });
      tx.update(configRef(db), { revision: c.revision + 1 });
    }
    if (issues.length) setIssue(issues.map(i => i.message).join(" ")); else tx.delete(issueRef);
  });
}

// An unresolved hold can predate the incremental Stripe window. Revisit only
// its active immutable entries, not historical charges or manually assigned rows.
async function reconcileHolds(db: Firestore, config: Config, accounts: LedgerAccount[], token: string) {
  const issues = await rows<LedgerIssue>(db, "accountingIssues");
  if (!issues.complete) return;
  const candidates: HoldCandidate[] = [];
  const retry: HoldCandidate[] = [];
  for (const issue of issues.data) {
    if (!issue.sourceKey?.startsWith("stripe:") || !/\(advance(_funding)?\):/.test(issue.message)) continue;
    const head = (await db.doc(`accountingSources/${ledgerHash(issue.sourceKey)}`).get()).data();
    if (!head?.entryId || (head.classification && head.classification !== STRIPE_HOLD.id)) continue;
    const entry = (await db.doc(`accountingEntries/${head.entryId}`).get()).data() as LedgerEntry | undefined;
    if (!entry || entry.reversedBy || entry.sourceKey !== issue.sourceKey || !validLines(entry.lines, accounts)) continue;
    // Never copy an old row's identity or revision fields into a replacement.
    const { sourceKey, date, description, reference, contact, lines, kind, origin } = entry;
    (head.classification ? retry : candidates).push({ entry: { sourceKey, date, description, reference, contact, lines, kind, origin }, issue });
  }
  const pairs = matchedHolds(candidates, config);
  if (!pairs.length && !retry.length) return;
  const account = accounts.find(a => a.id === STRIPE_HOLD.id);
  if (account && (account.archived || !account.system || account.type !== "asset" || account.money)) return;
  if (!account) {
    if (accounts.some(a => a.code === STRIPE_HOLD.code)) return;
    await db.doc(`accountingAccounts/${STRIPE_HOLD.id}`).create(STRIPE_HOLD);
    accounts.push(STRIPE_HOLD);
  }
  for (const pair of pairs) {
    // Reserve both classifications together. A retry after interruption will
    // pick up any still-open side via its issue, even outside the Stripe window.
    await db.runTransaction(async tx => {
      const cfg = await tx.get(configRef(db));
      if (cfg.data()?.syncToken !== token) fail("La sincronización cambió.", 409);
      const heads = await tx.getAll(...pair.map(row => db.doc(`accountingSources/${ledgerHash(row.entry.sourceKey!)}`)));
      if (heads.some((head, i) => head.data()?.classification || head.data()?.fingerprint !== sourceFingerprint(pair[i].entry)))
        fail("Los movimientos de Stripe cambiaron. Actualiza el libro.", 409);
      for (const head of heads) tx.update(head.ref, { classification: STRIPE_HOLD.id });
    });
    retry.push(...pair);
  }
  for (const { entry, issue } of retry) {
    await applySource(db, { key: entry.sourceKey!, entry, issues: [issue] }, accounts, token);
  }
}

// Two verified, cancelled Zelle simulations on 2026-12-14 had no real transfer.
// Scope this correction to their server-issued order numbers. Customer names,
// free text, cancellation alone or a matching amount never authorize exclusion.
const simulatedZelle = new Set([
  "3a99f2be6928f8cc3fb5efe36bad9fab1b28f24d09e38ddf3f6627c52212eb5f",
  "1ff57951199f5bdaf6fa3d2f0f7b60ee364743080f8ae1a3078f221d7b397128",
]);
export function verifiedSimulation(o: Order, hashes: ReadonlySet<string> = simulatedZelle) {
  return !!o.cancelledAt && o.paymentStatus === "refunded" && o.paymentMethod === "zelle" &&
    !o.stripePaymentIntentId && !o.stripeInvoiceId && o.totalCents === 4000 &&
    (o.chargedCents ?? o.totalCents) === 4000 && !o.tipCents && !!o.paidAt &&
    hashes.has(ledgerHash(o.orderNum || "")) && newYorkDateTime(o.paidAt).startsWith("2026-12-14");
}

export async function syncLedger(actor: Actor, db = adminDb()) {
  await initializeLedger(db);
  const token = randomUUID();
  const c = await db.runTransaction(async tx => {
    const snap = await tx.get(configRef(db)), cfg = snap.data() as Config; unlocked(cfg);
    tx.update(configRef(db), { syncToken: token, syncUntil: Date.now() + 300_000, complete: false }); return cfg;
  });
  let syncError: string | null = null;
  const startedAt = Date.now();
  try {
    const [orders, expenses, accounts, heads, refundSnap] = await Promise.all([
      rows<Order>(db, "orders"), rows<Expense>(db, "expenses"), rows<LedgerAccount>(db, "accountingAccounts"),
      rows<{ key: string; receiptId?: string; entryId?: string }>(db, "accountingSources"),
      db.collection("auditLog").where("action", "in", ["order.refund", "order.cancel"]).limit(LIMIT + 1).get(),
    ]);
    if (![orders, expenses, accounts, heads].every(r => r.complete) || refundSnap.size > LIMIT) fail("Hay más movimientos de los que caben en esta lectura. La sincronización quedó incompleta; no cierres el período.");
    const byId = new Map(orders.data.map(o => [o.id, o])), byPi = new Map(orders.data.filter(o => o.stripePaymentIntentId).map(o => [o.stripePaymentIntentId, o]));
    const projections = expenses.data.map(e => projectExpense(e, c));
    const simulations = new Set(orders.data.filter(o => verifiedSimulation(o)).map(o => o.id));
    const skipped = (key: string): Projection => ({ key, entry: null, issues: [] });
    const expenseKeys = new Set(expenses.data.map(e => `expense:${e.id}`));
    for (const head of heads.data) {
      if (head.key.startsWith("expense:") && !expenseKeys.has(head.key)) projections.push({ key: head.key, entry: null, issues: [] });
      if (head.key.startsWith("order:") && !byId.has(head.key.slice(6))) projections.push({ key: head.key, entry: null, preserve: true, issues: [{ id: head.key, sourceKey: head.key, blocking: true, message: `El origen ${head.key} ya no está disponible. Su cobro se conserva en el libro; revisa el historial.` }] });
    }
    // Read all requested pages before writing any Stripe rows. A failed page must
    // not masquerade as a complete income statement.
    if (!process.env.STRIPE_SECRET_KEY) syncError = "Stripe no está configurado. Los cobros con tarjeta aún no están incluidos.";
    else {
      try {
        let cursor: string | undefined, count = 0;
        do {
          const page = await stripe.balanceTransactions.list({ created: { gte: Math.floor(Math.max(dayStart(c.startDate), (c.stripeReadAt || 0) - 7 * 86400000) / 1000) }, limit: 100, ...(cursor ? { starting_after: cursor } : {}), expand: ["data.source"] });
          for (const bt of page.data) {
            const source = bt.source, pi = source && typeof source === "object" && "payment_intent" in source ? source.payment_intent : null;
            projections.push(projectStripe(bt, c, typeof pi === "string" ? byPi.get(pi) : undefined));
          }
          count += page.data.length; if (page.has_more && (count >= 5000 || !page.data.length)) fail("Stripe supera 5.000 movimientos. La importación requiere continuar por períodos.");
          cursor = page.has_more ? page.data.at(-1)?.id : undefined;
        } while (cursor);
      } catch { syncError = "No se pudo completar la lectura de Stripe. Vuelve a sincronizar; los informes están incompletos."; }
    }
    const cardReceipts = new Set(heads.data.filter(h => h.entryId && h.receiptId).map(h => h.receiptId));
    // Post processor rows before retiring any previous manual projection. A
    // missing or rejected receipt must not silently erase an existing entry.
    for (const p of projections) {
      if (syncError && p.key.startsWith("stripe:")) continue;
      await applySource(db, p, accounts.data, token);
      if (p.entry && p.receiptId && !cardReceipts.has(p.receiptId)) {
        const head = (await db.doc(`accountingSources/${ledgerHash(p.key)}`).get()).data();
        if (head?.entryId && head.receiptId === p.receiptId) cardReceipts.add(p.receiptId);
      }
    }
    if (!syncError) await reconcileHolds(db, c, accounts.data, token);
    const missingReceipt = (o: Order) => {
      const paidAt = paymentDate(o), receipt = processorReceipt(o);
      return onlineOrder(o) && ["paid", "refunded"].includes(o.paymentStatus) &&
        (o.stripePaymentIntentId || o.stripeInvoiceId) && (!paidAt || newYorkDateTime(paidAt).slice(0, 10) >= c.startDate) &&
        (!receipt || !cardReceipts.has(receipt));
    };
    const refunded = new Map<string, number>();
    const cancellations = new Map<string, CancellationAudit[]>();
    const operations = new Map<string, Set<string>>();
    for (const doc of refundSnap.docs) {
      const record = doc.data(), order = byId.get(record.meta?.orderId);
      if (!order || missingReceipt(order)) continue;
      if (record.action === "order.cancel") {
        const events = cancellations.get(order.id) ?? [];
        events.push(record);
        cancellations.set(order.id, events);
        continue;
      }
      if (record.meta?.operationId) {
        const ids = operations.get(order.id) ?? new Set<string>();
        ids.add(record.meta.operationId);
        operations.set(order.id, ids);
      }
      refunded.set(order.id, (refunded.get(order.id) || 0) + (record.meta?.amountCents || 0));
      const refund = simulations.has(order.id) ? skipped(`refund:${doc.id}`) : projectRefund(doc.id, record, order, c);
      await applySource(db, refund, accounts.data, token, order);
    }
    for (const o of orders.data) {
      const key = `card-receipt:${o.id}`, missing = missingReceipt(o);
      await applySource(db, { key, entry: null, issues: missing ? [{ id: key, sourceKey: key, orderId: o.id, blocking: true, message: `Pedido ${o.orderNum}: todavía no se ha encontrado su cobro en los movimientos de Stripe. Actualiza y comprueba el pago antes de cerrar las cuentas.` }] : [] }, accounts.data, token, o);
      if (missing) continue;
      const simulated = simulations.has(o.id);
      await applySource(db, simulated ? skipped(`order:${o.id}`) : projectOrder(o, c), accounts.data, token, o);
      const refundKey = `refund-total:${o.id}`;
      if (onlineOrder(o) && !o.stripeInvoiceId) continue;
      const cancellation = simulated ? skipped(refundKey) : projectCancellation(o,
        cancellations.get(o.id) ?? [], refunded.get(o.id) ?? 0, c, operations.get(o.id));
      await applySource(db, cancellation, accounts.data, token, o);
    }
  } catch (e) { syncError = e instanceof AccountingError ? e.message : "No se pudo completar la sincronización. Los movimientos ya guardados se conservan."; }
  finally {
    await db.runTransaction(async tx => {
      const snap = await tx.get(configRef(db)); if (snap.data()?.syncToken !== token) return;
      tx.update(configRef(db), { syncToken: null, syncUntil: 0, lastSyncAt: Date.now(), lastSyncError: syncError, complete: !syncError, ...(!syncError ? { stripeReadAt: startedAt } : {}) });
    });
  }
  await auditLog({ action: "accounting.sync", actor: { uid: actor.uid, email: actor.email || actor.uid }, summary: syncError ? "Sincronización contable incompleta" : "Sincronizó el libro contable", flagged: !!syncError });
  return accountingData(db);
}

async function matchInTransaction(tx: Transaction, db: Firestore, rowId: string, entry: LedgerEntry, config: Config) {
  const ref = db.doc(`accountingStatements/${idOf(rowId)}`), row = (await tx.get(ref)).data() as StatementRow | undefined;
  if (!row || row.status !== "pending") fail("El movimiento bancario ya fue conciliado o no existe.", 409);
  openDate(row.date, config);
  if (entry.reversedBy || entry.kind === "reversal" || entryMovement(entry, row.accountId) !== row.amountCents) fail("El importe y la cuenta del asiento deben coincidir con el extracto.");
  const matchRef = db.doc(`accountingMatches/${ledgerHash(`${entry.id}:${row.accountId}`)}`);
  if ((await tx.get(matchRef)).exists) fail("Ese asiento ya está conciliado con otro movimiento.", 409);
  return () => { tx.create(matchRef, { rowId: row.id, entryId: entry.id, accountId: row.accountId }); tx.update(ref, { status: "matched", entryId: entry.id }); };
}

async function invoiceToCorrect(tx: Transaction, db: Firestore, source: InvoiceRecordRef) {
  if (!source || !["entry", "bill"].includes(source.sourceType)) fail("Origen de factura inválido.");
  const ref = db.doc(`${source.sourceType === "entry" ? "accountingEntries" : "accountingBills"}/${idOf(source.sourceId)}`);
  const snapshot = await tx.get(ref);
  const record = snapshot.exists ? { ...snapshot.data(), id: snapshot.id } as LedgerEntry | Bill : undefined;
  if (!canCorrectInvoice(source.sourceType, record)) fail("Solo puedes reemplazar una factura anulada, sin pagos pendientes de anular y sin otra corrección registrada.", 409);
  return { ref, record: record! };
}

async function originalInvoiceDraft(tx: Transaction, db: Firestore, record: LedgerEntry | Bill) {
  const snapshots = record.invoiceDraftId
    ? [await tx.get(db.doc(`accountingInvoiceDrafts/${idOf(record.invoiceDraftId)}`))]
    : (await tx.get(db.collection("accountingInvoiceDrafts").where("postedId", "==", record.id).limit(2))).docs;
  const original = snapshots.length === 1 && snapshots[0].exists ? { ...snapshots[0].data(), id: snapshots[0].id } as InvoiceDraft : undefined;
  if (!original || original.status !== "posted" || original.postedId !== record.id || !/^[a-f0-9]{64}$/.test(original.sha256) || original.receiptUrl !== record.receiptUrl) fail("No se encontró el original archivado de esta factura. Revisa su comprobante antes de corregirla.", 409);
  return original;
}

/** Plan all cost-link writes before committing the replacement. Old links stay
 * with the inactive source as evidence and never contribute a second cost. */
async function correctionCostLinks(tx: Transaction, db: Firestore, source: InvoiceRecordRef, target: InvoiceRecordRef, original: PurchaseInvoice, corrected: PurchaseInvoice, actor: Actor) {
  const refs = original.items.flatMap((_, index) => {
    const id = ledgerHash(JSON.stringify([source.sourceType, source.sourceId, index]));
    return [db.doc(`costIngredientLinks/${id}`), db.doc(`costPackagingLinks/${id}`)];
  });
  const links = refs.length ? await tx.getAll(...refs) : [];
  const catalogRefs = links.flatMap((snap, index) => {
    const link = snap.data(), id = index % 2 === 0 ? link?.ingredientId : link?.materialId;
    return id ? [db.doc(`${index % 2 === 0 ? "costIngredients" : "costPackagingMaterials"}/${idOf(id)}`)] : [];
  });
  const catalog = new Map((catalogRefs.length ? await tx.getAll(...catalogRefs) : []).map(s => [s.ref.path, s]));
  const lineMap = invoiceCorrectionLineMap(original, corrected), writes: (() => void)[] = [];
  let preservedCostLinks = 0, costLinksToReview = 0;
  links.forEach((snap, index) => {
    const ingredient = index % 2 === 0, oldIndex = Math.floor(index / 2), nextIndex = lineMap.get(oldIndex);
    const link = snap.data() as IngredientLink & PackagingLink | undefined;
    if (!link || !(ingredient ? link.ingredientId : link.materialId)) return;
    const other = links[ingredient ? index + 1 : index - 1]?.data();
    const materialId = ingredient ? link.ingredientId! : link.materialId!;
    const item = catalog.get(`${ingredient ? "costIngredients" : "costPackagingMaterials"}/${materialId}`);
    let valid = nextIndex !== undefined && item?.exists && link.sourceType === source.sourceType && link.sourceId === source.sourceId && link.lineIndex === oldIndex && !(ingredient ? other?.materialId : other?.ingredientId);
    if (valid) {
      try {
        if (ingredient) ingredientCost(corrected, nextIndex!, link.content, link.contentUnit, item!.data()!.baseUnit as BaseUnit);
        else packagingPurchaseCost(corrected, nextIndex!, link.unitsPerPurchaseUnit);
      } catch { valid = false; }
    }
    if (!valid) { costLinksToReview++; return; }
    const id = ledgerHash(JSON.stringify([target.sourceType, target.sourceId, nextIndex]));
    const value = { ...target, lineIndex: nextIndex!, version: 1, updatedAt: Date.now(), updatedBy: actor.uid, copiedFrom: snap.id,
      ...(ingredient ? { ingredientId: link.ingredientId, content: link.content, contentUnit: link.contentUnit } : { materialId: link.materialId, unitsPerPurchaseUnit: link.unitsPerPurchaseUnit }) };
    writes.push(() => tx.create(db.doc(`${ingredient ? "costIngredientLinks" : "costPackagingLinks"}/${id}`), value));
    preservedCostLinks++;
  });
  return { writes, preservedCostLinks, costLinksToReview };
}

/** Every administrative mutation uses the same config revision transaction,
 * serializing period closing, partial payments and idempotency checks. */
export async function mutateLedger(body: Body, actor: Actor, db = adminDb()) {
  await initializeLedger(db);
  const action = short(body.action), requestId = idOf(body.requestId), fingerprint = ledgerHash(JSON.stringify(body));
  const result = await db.runTransaction(async tx => {
    const reqRef = db.doc(`accountingRequests/${requestId}`);
    // Keep one transaction's reads in order. A failed concurrent query must not
    // keep running against a transaction that the SDK has already rolled back.
    const [saved, cfg] = await tx.getAll(reqRef, configRef(db));
    if (saved.exists) { if (saved.data()?.fingerprint !== fingerprint) fail("Ese identificador ya se usó para otro movimiento.", 409); return saved.data()?.result as MutationResult; }
    const c = cfg.data() as Config; unlocked(c);
    const accountSnap = await tx.get(db.collection("accountingAccounts"));
    const accounts = accountSnap.docs.map(d => ({ ...d.data(), id: d.id }) as LedgerAccount);
    let out: MutationResult = {};
    const writes: (() => void)[] = [];
    const post = (entry: SourceEntry, id = requestId) => {
      if (!validLines(entry.lines, accounts)) fail("El asiento debe cuadrar: el total del debe y del haber tiene que ser igual.");
      const complete: LedgerEntry = clean({ ...entry, id, createdAt: Date.now(), createdBy: actor.email || actor.uid });
      writes.push(() => tx.create(db.doc(`accountingEntries/${id}`), complete)); out = { id }; return complete;
    };
    let issueAudit = {};
    if (action === "review-issues") {
      const change = await changeIssueReview(tx, db, body, actor);
      issueAudit = { issueIds: change.ids, reviewed: body.reviewed };
      writes.push(change.write);
    } else if (action === "balance-reference") {
      // These private observations are not journal entries and never change the import window.
      const { key, date, point, cents, previousVersion } = body;
      if (key !== "bank" && key !== "cash") fail("Selecciona banco o caja.");
      const accountId = key === "bank" ? c.bankAccount : c.cashAccount;
      if (!accounts.some(a => a.id === accountId && a.type === "asset" && a.money && !a.archived)
        || c.bankAccount === c.cashAccount || accountId === c.stripeAccount) fail("Revisa la cuenta de seguimiento.");
      if (!validLedgerDate(date) || date < c.startDate || date > ledgerToday()) fail("Indica una fecha válida del libro hasta hoy.");
      if (point !== "start" && point !== "end") fail("Elige el inicio o el cierre del día.");
      if (typeof cents !== "number" || !Number.isSafeInteger(cents) || Math.abs(cents) > 1_000_000_000
        || (key === "cash" && cents < 0)) fail("Revisa el importe de referencia.");
      const prior = c.balanceReferences?.[key];
      if (previousVersion !== (prior?.version ?? 0) || body.accountId !== accountId)
        fail("La referencia cambió. Actualiza los registros antes de guardar.", 409);
      const reference = { accountId, date, point, cents, version: (prior?.version ?? 0) + 1 };
      writes.push(() => tx.update(configRef(db), { ["balanceReferences." + key]: reference }));
    } else if (action === "correct-invoice") {
      const source: InvoiceRecordRef = { sourceType: body.sourceType as InvoiceRecordRef["sourceType"], sourceId: idOf(body.id) };
      const { ref, record } = await invoiceToCorrect(tx, db, source);
      const pending = record.correctionDraftId ? (await tx.get(db.doc(`accountingInvoiceDrafts/${idOf(record.correctionDraftId)}`))).data() as InvoiceDraft | undefined : undefined;
      if (pending && ["review", "failed"].includes(pending.status) && pending.replacementOf?.sourceType === source.sourceType && pending.replacementOf.sourceId === source.sourceId) out = { id: pending.id };
      else {
        const original = await originalInvoiceDraft(tx, db, record);
        const draft: InvoiceDraft = clean({ id: requestId, status: "review", receiptUrl: original.receiptUrl, storagePath: original.storagePath, sha256: original.sha256, createdAt: Date.now(), invoice: record.invoice!, warnings: [], replacementOf: source, originalDraftId: original.id, sourceSupplier: original.sourceSupplier, sourceItems: original.sourceItems });
        writes.push(() => { tx.create(db.doc(`accountingInvoiceDrafts/${requestId}`), { ...draft, createdBy: actor.uid }); tx.update(ref, { correctionDraftId: requestId }); });
        out = { id: requestId };
      }
      if (body.duplicateDraftId) {
        const duplicateRef = db.doc(`accountingInvoiceDrafts/${idOf(body.duplicateDraftId)}`), duplicate = (await tx.get(duplicateRef)).data() as InvoiceDraft | undefined;
        if (!duplicate || !["review", "failed"].includes(duplicate.status) || duplicate.duplicateId !== source.sourceId || duplicate.replacementOf) fail("El borrador duplicado cambió. Actualiza la factura antes de continuar.", 409);
        writes.push(() => tx.update(duplicateRef, { status: "dismissed", correctionDraftId: out.id }));
      }
    } else if (action === "invoice" || action === "dismiss-invoice") {
      const draftRef = db.doc(`accountingInvoiceDrafts/${idOf(body.draftId)}`), draft = (await tx.get(draftRef)).data() as InvoiceDraft | undefined;
      if (!draft || !["review", "failed"].includes(draft.status)) fail("Esta factura ya fue registrada o todavía se está leyendo.", 409);
      if (action === "dismiss-invoice") writes.push(() => tx.update(draftRef, { status: "dismissed" }));
      else {
        if (body.reviewed !== true) fail("Revisa los datos contra el original antes de guardar.");
        if (!draft.receiptUrl || !/^[a-f0-9]{64}$/.test(draft.sha256)) fail("Primero termina de subir el documento original.");
        try { await assertPrivateInvoiceReceipt(tx, db, draft.receiptUrl, draft); }
        catch (e) { if (e instanceof AccountingReceiptError) fail(e.message, e.status); throw e; }
        let invoice; try { invoice = validatePurchaseInvoice(body.invoice); } catch (e) { fail((e as Error).message); }
        const mathErrors = invoiceMathErrors(invoice); if (mathErrors.length) fail(mathErrors.join(" "));
        if (invoice.date > ledgerToday()) fail("La factura no puede tener una fecha futura.");
        const category = accounts.find(a => a.id === body.categoryId && a.type === "expense" && !a.archived);
        if (!category || !["paid", "payable"].includes(String(body.mode))) fail("Selecciona categoría y estado de pago.");
        if (body.mode === "payable" && !invoice.dueDate) fail("Indica el vencimiento de la factura por pagar.");
        const replacement = draft.replacementOf ? await invoiceToCorrect(tx, db, draft.replacementOf) : null;
        if (replacement) {
          const original = await originalInvoiceDraft(tx, db, replacement.record);
          if (replacement.record.correctionDraftId !== draft.id || original.id !== draft.originalDraftId || original.sha256 !== draft.sha256 || original.receiptUrl !== draft.receiptUrl) fail("La corrección no coincide con el original archivado. Actualiza la factura.", 409);
        }
        const identity = invoiceIdentity(invoice), keys = [`file:${draft.sha256}`, ...(identity ? [`number:${identity}`] : [])];
        const refs = keys.map(key => db.doc(`accountingInvoiceKeys/${ledgerHash(key)}`));
        const existing = await tx.getAll(...refs);
        const ownsKey = (value: FirebaseFirestore.DocumentData | undefined) => replacement && value?.recordId === draft.replacementOf!.sourceId && value.mode === (draft.replacementOf!.sourceType === "entry" ? "paid" : "payable");
        if (existing.some(s => s.exists && !ownsKey(s.data()))) fail("Esta factura ya está registrada. Revisa el libro o las cuentas pendientes.", 409);
        // The old number may have been a transcription error. Release only the
        // uniqueness index owned by this invoice; its original history remains.
        const oldIdentity = replacement ? invoiceIdentity(replacement.record.invoice!) : null;
        if (oldIdentity && oldIdentity !== identity) {
          const oldRef = db.doc(`accountingInvoiceKeys/${ledgerHash(`number:${oldIdentity}`)}`), old = await tx.get(oldRef);
          if (old.exists && ownsKey(old.data())) writes.push(() => tx.delete(oldRef));
        }
        // Also recognize invoices entered manually before document capture existed.
        if (invoice.number) {
          const bills = await tx.get(db.collection("accountingBills").where("reference", "==", invoice.number).limit(101));
          const entries = await tx.get(db.collection("accountingEntries").where("reference", "==", invoice.number).limit(101));
          if (bills.size > 100 || entries.size > 100 || [...bills.docs, ...entries.docs].some(d => invoiceIdentity({ ...invoice, supplier: d.data().contact || "" }) === identity && !d.data().cancelledAt && !d.data().reversedBy && !d.data().reversalOf)) fail("Ya existe una factura con ese proveedor y número. Revisa la cuenta existente.", 409);
        }
        const history = { invoiceDraftId: draft.id, ...(draft.replacementOf ? { replacementOf: draft.replacementOf } : {}) };
        const target: InvoiceRecordRef = { sourceType: body.mode === "paid" ? "entry" : "bill", sourceId: requestId };
        const costLinks = replacement ? await correctionCostLinks(tx, db, draft.replacementOf!, target, replacement.record.invoice!, invoice, actor) : null;
        if (body.mode === "paid") {
          const date = openDate(body.paymentDate, c), account = accounts.find(a => a.id === body.accountId && a.money && !a.archived);
          if (!account || date < invoice.date) fail("Revisa la cuenta y la fecha del pago.");
          post({ ...history, date, description: `Factura · ${invoice.supplier}${invoice.number ? ` · ${invoice.number}` : ""}`, kind: "expense", origin: "manual", invoice, contact: invoice.supplier, reference: invoice.number, receiptUrl: draft.receiptUrl, lines: makeSimpleLines("expense", invoice.totalCents!, account.id, category.id) });
        } else {
          const bill: Bill = { ...history, id: requestId, direction: "payable", contact: invoice.supplier, reference: invoice.number, description: `Factura de ${invoice.supplier}`, date: invoice.date, dueDate: invoice.dueDate, amountCents: invoice.totalCents!, paidCents: 0, categoryId: category.id, receiptUrl: draft.receiptUrl, invoice };
          writes.push(() => tx.create(db.doc(`accountingBills/${requestId}`), { ...bill, createdAt: Date.now(), createdBy: actor.uid })); out = { id: requestId };
        }
        if (replacement && costLinks) {
          writes.push(...costLinks.writes, () => tx.update(replacement.ref, { replacedBy: target }));
          out = { ...out, preservedCostLinks: costLinks.preservedCostLinks, costLinksToReview: costLinks.costLinksToReview };
        }
        if (body.rememberItems === true) writes.push(() => rememberInvoiceItems(tx, db, draft, invoice, actor.uid));
        writes.push(() => { refs.forEach((ref, index) => { const key = { recordId: requestId, draftId: draft.id, mode: body.mode }; if (existing[index].exists) tx.set(ref, key); else tx.create(ref, key); }); tx.update(draftRef, { status: "posted", postedId: requestId, invoice, postedAt: Date.now(), postedBy: actor.uid }); });
      }
    } else if (action === "entry") {
      const kind = short(body.kind) as EntryKind, date = openDate(body.date, c), description = short(body.description);
      if (!description) fail("Escribe el concepto del movimiento.");
      if (!["income", "expense", "transfer", "contribution", "withdrawal", "loan", "repayment", "asset", "journal"].includes(kind)) fail("Tipo de movimiento inválido.");
      const lines = kind === "journal" ? body.lines : makeSimpleLines(kind, amount(body.amountCents), idOf(body.accountId), short(body.categoryId), short(body.otherAccountId));
      if (!validLines(lines, accounts) || !validateSimpleAccounts(kind, lines, accounts)) fail("Selecciona cuentas válidas para este movimiento.");
      const receiptUrl = await receipt(body.receiptUrl, tx, db, actor.uid);
      const entry = post({ date, description, kind, lines, origin: "manual", reference: short(body.reference, 100), contact: short(body.contact, 120), receiptUrl });
      if (body.statementId) writes.push(await matchInTransaction(tx, db, idOf(body.statementId), entry, c));
    } else if (action === "reverse") {
      const ref = db.doc(`accountingEntries/${idOf(body.id)}`), entry = (await tx.get(ref)).data() as LedgerEntry | undefined;
      if (!entry || !["manual", "bill"].includes(entry.origin) || entry.kind === "opening" || entry.reversedBy || entry.reversalOf) fail("Solo puedes anular movimientos manuales o pagos registrados activos. Corrige los automáticos en su origen.");
      openDate(entry.date, c); const date = openDate(body.date, c), reason = short(body.reason);
      if (!reason || date < entry.date) fail("Indica el motivo y una fecha igual o posterior al movimiento.");
      const matched = await tx.get(db.collection("accountingMatches").where("entryId", "==", entry.id).limit(1));
      if (!matched.empty) fail("Deshaz la conciliación de este movimiento antes de anularlo.");
      if (entry.origin === "bill") {
        const billRef = db.doc(`accountingBills/${idOf(entry.sourceKey?.replace(/^bill:/, ""))}`), bill = (await tx.get(billRef)).data() as Bill | undefined;
        const value = entry.lines[0].debit + entry.lines[0].credit;
        if (!bill || bill.paidCents < value) fail("El saldo del documento no permite anular este pago.", 409);
        writes.push(() => tx.update(billRef, { paidCents: bill.paidCents - value }));
      }
      const reverse = post({ date, kind: "reversal", origin: "manual", description: `Anulación: ${reason}`, lines: reverseLines(entry.lines), reversalOf: entry.id });
      writes.push(() => tx.update(ref, { reversedBy: reverse.id }));
    } else if (action === "account") {
      const name = short(body.name, 70), code = short(body.code, 12), type = short(body.type) as LedgerAccount["type"];
      if (!name || !/^[0-9A-Za-z.-]{1,12}$/.test(code) || !ACCOUNT_TYPES[type] || accounts.some(a => a.code === code)) fail("Indica nombre, tipo y un código de cuenta que no esté utilizado.");
      const id = `custom-${requestId}`;
      writes.push(() => tx.create(db.doc(`accountingAccounts/${id}`), { id, name, code, type, money: body.money === true && ["asset", "liability"].includes(type), system: false })); out = { id };
    } else if (action === "opening") {
      const account = accounts.find(a => a.id === body.accountId);
      if (!account || !["asset", "liability"].includes(account.type) || account.openingRecorded) fail("Esta cuenta ya tiene apertura o no admite saldo inicial.");
      openDate(c.startDate, c);
      const value = body.amountCents;
      if (typeof value !== "number" || !Number.isSafeInteger(value) || Math.abs(value) > 1_000_000_000) fail("Saldo inválido.");
      if (value) { const n = account.type === "asset" ? value : -value; post({ date: c.startDate, kind: "opening", origin: "manual", description: `Saldo inicial · ${account.name}`, lines: [signedLine(account.id, n), signedLine("opening", -n)] }); }
      writes.push(() => tx.update(db.doc(`accountingAccounts/${account.id}`), { openingRecorded: true }));
    } else if (action === "config") {
      const existing = await tx.get(db.collection("accountingEntries").limit(1));
      if (!existing.empty || c.closedThrough) fail("La fecha de inicio solo se cambia antes de registrar movimientos.");
      if (!validLedgerDate(body.startDate) || body.startDate > ledgerToday()) fail("Fecha de inicio inválida.");
      // An empty first import may have advanced the Stripe cursor. Moving the
      // opening date back must read that earlier history on the next import.
      writes.push(() => tx.update(configRef(db), { startDate: body.startDate, stripeReadAt: 0, complete: false }));
    } else if (action === "bill") {
      const direction = body.direction, date = short(body.date), dueDate = short(body.dueDate), category = accounts.find(a => a.id === body.categoryId);
      if (!["payable", "receivable"].includes(String(direction)) || !validLedgerDate(date) || !validLedgerDate(dueDate) || dueDate < date || !short(body.contact) || !short(body.description)) fail("Completa contacto, concepto, fecha y vencimiento.");
      if (category?.type !== (direction === "payable" ? "expense" : "income") || category.archived) fail("Selecciona una categoría activa de ingreso o gasto.");
      const receiptUrl = await receipt(body.receiptUrl, tx, db, actor.uid);
      const bill: Bill = { id: requestId, direction: direction as Bill["direction"], date, dueDate, categoryId: category.id, contact: short(body.contact, 120), description: short(body.description), reference: short(body.reference, 100), amountCents: amount(body.amountCents), paidCents: 0, receiptUrl };
      writes.push(() => tx.create(db.doc(`accountingBills/${requestId}`), { ...bill, createdAt: Date.now(), createdBy: actor.uid })); out = { id: requestId };
    } else if (action === "settle") {
      const ref = db.doc(`accountingBills/${idOf(body.id)}`), bill = (await tx.get(ref)).data() as Bill | undefined;
      if (!bill || bill.cancelledAt) fail("La cuenta pendiente ya no está disponible.");
      const n = amount(body.amountCents); if (n > bill.amountCents - bill.paidCents) fail("El pago supera el saldo pendiente.", 409);
      const account = accounts.find(a => a.id === body.accountId); if (!account?.money) fail("Selecciona la cuenta del pago.");
      const date = openDate(body.date, c); if (date < bill.date) fail("El pago no puede ser anterior al documento.");
      const lines = makeSimpleLines(bill.direction === "payable" ? "expense" : "income", n, account.id, bill.categoryId);
      post({ date, description: `${bill.direction === "payable" ? "Pago" : "Cobro"} · ${bill.description}`, kind: bill.direction === "payable" ? "expense" : "income", origin: "bill", sourceKey: `bill:${bill.id}`, lines, reference: bill.reference, contact: bill.contact, receiptUrl: bill.receiptUrl || null, ...(bill.invoice ? { invoice: bill.invoice } : {}) });
      writes.push(() => tx.update(ref, { paidCents: bill.paidCents + n }));
    } else if (action === "cancel-bill") {
      const ref = db.doc(`accountingBills/${idOf(body.id)}`), bill = (await tx.get(ref)).data() as Bill | undefined;
      if (!bill || bill.paidCents || bill.cancelledAt) fail("Solo se puede anular una cuenta sin pagos registrados.");
      if (!short(body.reason)) fail("Indica el motivo de la anulación.");
      writes.push(() => tx.update(ref, { cancelledAt: Date.now(), reason: short(body.reason) }));
    } else if (action === "classify") {
      const ref = db.doc(`accountingSources/${ledgerHash(short(body.sourceKey))}`), head = (await tx.get(ref)).data();
      const account = accounts.find(a => a.id === body.accountId);
      if (!head?.entryId || !account || account.id === "unassigned") fail("Selecciona una cuenta válida.");
      const oldRef = db.doc(`accountingEntries/${head.entryId}`), old = (await tx.get(oldRef)).data() as LedgerEntry;
      openDate(old.date, c); if (!old.lines.some(l => l.accountId === "unassigned")) fail("Este movimiento ya está clasificado.");
      if (["expense", "order"].includes(old.origin) && !account.money) fail("Selecciona la cuenta desde la que se pagó o recibió el dinero.");
      const matches = await tx.get(db.collection("accountingMatches").where("entryId", "==", old.id));
      const reverse = post({ date: old.date, description: `Clasificación · ${old.description}`, kind: "reversal", origin: "system", lines: reverseLines(old.lines), reversalOf: old.id }, `${requestId}-reverse`);
      const updated = post({ ...old, lines: old.lines.map(l => l.accountId === "unassigned" ? { ...l, accountId: account.id } : l) });
      writes.push(() => { tx.update(oldRef, { reversedBy: reverse.id }); tx.update(ref, { classification: account.id, entryId: updated.id, fingerprint: sourceFingerprint(updated) }); tx.delete(db.doc(`accountingIssues/${ledgerHash(short(body.sourceKey))}`)); for (const match of matches.docs) { tx.delete(match.ref); tx.update(db.doc(`accountingStatements/${match.data().rowId}`), { status: "pending", entryId: null, reason: "La clasificación cambió. Vuelve a conciliar el movimiento." }); } });
    } else if (action === "import") {
      const account = accounts.find(a => a.id === body.accountId);
      if (!account?.money || !Array.isArray(body.rows) || !body.rows.length || body.rows.length > 100) fail("Selecciona una cuenta e importa entre 1 y 100 filas por lote.");
      const imports: StatementRow[] = body.rows.map((raw: Body) => {
        if (!raw || !validLedgerDate(raw.date) || typeof raw.amountCents !== "number" || !Number.isSafeInteger(raw.amountCents) || !raw.amountCents || Math.abs(raw.amountCents) > 1_000_000_000 || !short(raw.description)) fail("El extracto contiene fechas, importes o conceptos inválidos.");
        const key = idOf(raw.importKey);
        return { id: ledgerHash(`${account.id}:${key}`), accountId: account.id, date: raw.date, amountCents: raw.amountCents, description: short(raw.description), reference: short(raw.reference, 100), status: "pending" };
      });
      if (new Set(imports.map(r => r.id)).size !== imports.length) fail("El archivo contiene identificadores duplicados.");
      const existing = await tx.get(db.collection("accountingStatements").where("accountId", "==", account.id).limit(LIMIT + 1));
      if (existing.size > LIMIT) fail("Esta cuenta necesita importar el extracto por períodos más cortos.");
      const saved = new Map(existing.docs.map(d => [d.id, d.data() as StatementRow]));
      for (const row of imports) {
        const prev = saved.get(row.id);
        if (prev) { if (prev.date !== row.date || prev.amountCents !== row.amountCents || prev.description !== row.description) fail("Este extracto ya fue importado con datos diferentes.", 409); continue; }
        openDate(row.date, c);
        row.duplicate = [...saved.values()].some(r => r.date === row.date && r.amountCents === row.amountCents && r.description === row.description);
        saved.set(row.id, row); writes.push(() => tx.create(db.doc(`accountingStatements/${row.id}`), row));
      }
    } else if (action === "match") {
      const entry = (await tx.get(db.doc(`accountingEntries/${idOf(body.entryId)}`))).data() as LedgerEntry | undefined;
      if (!entry) fail("El asiento no existe.");
      writes.push(await matchInTransaction(tx, db, idOf(body.id), entry, c));
    } else if (action === "unmatch" || action === "ignore") {
      const ref = db.doc(`accountingStatements/${idOf(body.id)}`), row = (await tx.get(ref)).data() as StatementRow | undefined;
      if (!row) fail("El movimiento no existe.");
      openDate(row.date, c);
      if (action === "ignore" && (row.status !== "pending" || !short(body.reason))) fail("Indica el motivo para excluir una fila pendiente.");
      writes.push(() => { if (row.entryId) tx.delete(db.doc(`accountingMatches/${ledgerHash(`${row.entryId}:${row.accountId}`)}`)); tx.update(ref, { status: action === "ignore" ? "ignored" : "pending", entryId: null, reason: short(body.reason) }); });
    } else if (action === "close") {
      const through = short(body.date);
      if (!validLedgerDate(through) || through >= ledgerToday() || through < c.startDate || (c.closedThrough && through <= c.closedThrough)) fail("Selecciona el último día de un período anterior a hoy.");
      if (!c.complete || !c.lastSyncAt || Date.now() - c.lastSyncAt > 300_000) fail("Actualiza los cobros antes de cerrar el período.");
      const issues = await tx.get(db.collection("accountingIssues").where("blocking", "==", true).limit(1));
      const statements = await tx.get(db.collection("accountingStatements").where("status", "==", "pending").limit(LIMIT + 1));
      const invoiceDrafts = await tx.get(db.collection("accountingInvoiceDrafts").where("status", "in", ["reading", "review", "failed"]).limit(LIMIT + 1));
      if (!issues.empty || statements.size > LIMIT || statements.docs.some(d => d.data().date <= through)) fail("Resuelve los movimientos por revisar y concilia los extractos del período antes de cerrarlo.");
      if (invoiceDrafts.size > LIMIT || invoiceDrafts.docs.some(d => !validLedgerDate(d.data().invoice?.date) || d.data().invoice.date <= through)) fail("Revisa o descarta las facturas pendientes del período antes de cerrarlo.");
      writes.push(() => tx.update(configRef(db), { closedThrough: through }));
    } else if (action === "reopen") {
      if (!c.closedThrough || !short(body.reason)) fail("Indica el motivo para reabrir los períodos.");
      writes.push(() => tx.update(configRef(db), { closedThrough: null }));
    } else fail("Acción contable desconocida.");
    // All reads above; Firestore requires every read before the first write.
    for (const write of writes) write();
    tx.update(configRef(db), { revision: c.revision + 1 });
    tx.create(reqRef, { ...issueAudit, fingerprint, result: out, action, actorUid: actor.uid, actorEmail: actor.email || "", createdAt: Date.now(), reason: short(body.reason) });
    return out;
  });
  await auditLog({ action: "accounting.change", actor: { uid: actor.uid, email: actor.email || actor.uid }, summary: `Contabilidad · ${action}`, meta: { requestId, ...result }, flagged: ["reverse", "reopen", "opening", "close"].includes(action) });
  return result;
}

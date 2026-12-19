import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import { entryMovement, ledgerReport } from "../accounting";
import { blankInvoice, type PurchaseInvoice } from "../purchaseInvoice";
vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const processor = vi.hoisted(() => ({ list: vi.fn(async (_args?: unknown): Promise<{ data: Record<string, unknown>[]; has_more: boolean }> => ({ data: [], has_more: false })) }));
vi.mock("@/lib/stripe", () => ({ stripe: { balanceTransactions: processor } }));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => { if (!enabled) throw new Error("Emulator required"); return getFirestore(getApps().find(a => a.name === "accounting") ?? initializeApp({ projectId: "demo-nac-accounting" }, "accounting")); },
  verifyAdmin: async (header: string) => header === "Bearer admin" ? { uid: "admin", email: "admin@example.com" } : null,
}));
let db: FirebaseFirestore.Firestore, server: typeof import("../accountingServer"), api: typeof import("@/app/api/admin/accounting/route");
const actor = { uid: "admin", email: "admin@example.com" }, date = "2026-01-10";
const entry = (patch: Record<string, unknown> = {}) => ({ requestId: randomUUID(), action: "entry", kind: "expense", accountId: "bank", categoryId: "ingredients", amountCents: 1000, description: "Flour", date, ...patch });
const mutate = (body: Record<string, unknown>) => server.mutateLedger(body, actor, db);
const report = async () => { const d = await server.accountingData(db); return ledgerReport(d.accounts, d.entries, "2026-01-01", "2026-12-31"); };
const req = (who: string, body?: unknown) => new Request("https://example.com/api/admin/accounting", { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${who}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const tx = (patch: Record<string, unknown> = {}) => ({ id: "txn_invoice", currency: "usd", reporting_category: "charge", amount: 6000, fee: 204, net: 5796, created: Date.parse(`${date}T17:00Z`) / 1000, source: { payment_intent: "pi_invoice" }, ...patch });
beforeAll(async () => { if (!enabled) return; db = (await import("../firebase/admin")).adminDb(); server = await import("../accountingServer"); api = await import("@/app/api/admin/accounting/route"); });
beforeEach(async () => {
  if (!enabled) return; for (const col of await db.listCollections()) await db.recursiveDelete(col);
  vi.clearAllMocks(); vi.stubEnv("STRIPE_SECRET_KEY", "test-placeholder"); processor.list.mockResolvedValue({ data: [], has_more: false });
  await server.initializeLedger(db); await db.doc("accountingConfig/main").update({ startDate: "2026-01-01" });
});
afterAll(() => vi.unstubAllEnvs());

describe.skipIf(!enabled)("balance references", () => {
  const bank = { action: "balance-reference", key: "bank", accountId: "bank", previousVersion: 0, date, point: "start", cents: 12500 };
  it("only updates private settings and protects retries and concurrent changes", async () => {
    await mutate(entry());
    const order = db.doc("orders/pending");
    const original = { paymentStatus: "pending", totalCents: 4000 };
    await order.set(original);
    const before = await server.accountingData(db);
    const body = { ...bank, requestId: randomUUID() };
    expect((await api.POST(req("visitor", body))).status).toBe(403);
    expect((await api.POST(req("admin", body))).ok).toBe(true);
    await mutate(body);
    const saved = await server.accountingData(db);
    expect(saved.config.balanceReferences).toEqual({ bank: { accountId: "bank", date, point: "start", cents: 12500, version: 1 } });
    expect(saved.config.revision).toBe(before.config.revision + 1);
    await expect(mutate({ ...bank, requestId: randomUUID() })).rejects.toThrow("cambió");
    await mutate({ ...bank, key: "cash", accountId: "cash", cents: 0, point: "end", requestId: randomUUID() });
    const after = await server.accountingData(db);
    expect(after.config.balanceReferences?.cash?.cents).toBe(0);
    expect(after.config.balanceReferences?.bank).toEqual(saved.config.balanceReferences?.bank);
    expect(after.config.startDate).toBe(before.config.startDate);
    expect(after.entries).toEqual(before.entries);
    expect((await order.get()).data()).toEqual(original);
  });
  it("rejects invalid references without saving", async () => {
    for (const patch of [{ cents: 1.5 }, { key: "cash", accountId: "cash", cents: -2 }, { date: "2025-01-01" },
      { date: "2999-01-01" }, { key: "stripe" }, { accountId: "cash" }, { point: "noon" }]) {
      await expect(mutate({ ...bank, ...patch, requestId: randomUUID() })).rejects.toThrow();
    }
    expect((await server.accountingData(db)).config.balanceReferences).toBeUndefined();
  });
});

describe.skipIf(!enabled)("wholesale terms", () => {
  it("keeps profile changes separate and locks concurrent or already invoiced edits", async () => {
    const profile = await import("@/app/api/admin/customer-meta/route");
    const dates = await import("@/app/api/admin/orders/due-date/route");
    const key = "wholesaleA", paymentTerms = { from: "delivery", days: 15 };
    const ref = db.doc("orders/alpha");
    const original = { userId: key, wholesale: true, confirmedDate: date, paymentStatus: "pending", totalCents: 5000 };
    await ref.set(original);
    expect((await profile.POST(req("admin", { key, paymentTerms: { ...paymentTerms, days: -1 } }))).status).toBe(400);
    expect((await profile.POST(req("admin", { key, paymentTerms }))).ok).toBe(true);
    expect((await db.doc("customerMeta/" + key).get()).data()?.paymentTerms).toEqual(paymentTerms);
    expect((await ref.get()).data()).toEqual(original);
    const body = { orderId: "alpha", previous: null, delivery: date, date: "2026-02-01" };
    expect((await dates.POST(req("visitor", body))).status).toBe(403);
    expect((await dates.POST(req("admin", { ...body, date: "2026-02-30" }))).status).toBe(400);
    expect((await dates.POST(req("admin", body))).ok).toBe(true);
    expect((await dates.POST(req("admin", body))).status).toBe(409);
    await ref.update({ stripeInvoiceId: "in_123", stripeInvoiceStatus: "open" });
    expect((await dates.POST(req("admin", { ...body, previous: body.date, date: null }))).status).toBe(409);
    expect((await ref.get()).data()).toMatchObject({ ...original, paymentDueDate: body.date, stripeInvoiceId: "in_123" });
    expect((await server.accountingData(db)).entries).toHaveLength(0);
  });
});

describe.skipIf(!enabled)("captured supplier invoices", () => {
  const invoice = (): PurchaseInvoice => ({ ...blankInvoice(), supplier: "Bakery Supply", number: "F-123", date, dueDate: "2026-01-20", subtotalCents: 9000, shippingCents: 1000, totalCents: 10000, items: [{ description: "Flour", quantity: 3, unit: "bag", unitPriceCents: 3000, amountCents: 9000 }] });
  async function draft(patch: Record<string, unknown> = {}) {
    const id = randomUUID(); await db.doc(`accountingInvoiceDrafts/${id}`).set({ id, status: "review", storagePath: `expense-receipts/invoice-${id}.jpg`, sha256: "a".repeat(64), receiptUrl: "https://example.com/saved-original", createdAt: Date.now(), warnings: [], invoice: invoice(), ...patch }); return id;
  }
  const capture = (draftId: string, patch: Record<string, unknown> = {}) => entry({ action: "invoice", draftId, invoice: invoice(), reviewed: true, mode: "payable", paymentDate: date, ...patch });

  it("learns confirmed presentation only after an atomic valid posting", async () => {
    const { recallInvoiceItems } = await import("../invoiceMemory");
    const original = invoice(), extracted = await recallInvoiceItems(db, original);
    const id = await draft(extracted);
    const reviewedInvoice = { ...extracted.invoice, items: extracted.invoice.items.map(i => ({ ...i, description: "Harina de pan", packageSize: "50 lb", unit: "bolsa" })) };
    await expect(mutate(capture(id, { invoice: { ...reviewedInvoice, totalCents: 1 }, rememberItems: true }))).rejects.toThrow("total");
    expect((await db.collection("accountingInvoiceMemory").get()).empty).toBe(true);
    await mutate(capture(id, { invoice: reviewedInvoice, rememberItems: true }));
    const next = { ...original, items: original.items.map(i => ({ ...i, quantity: 1, unitPriceCents: 4500, amountCents: 4500 })) };
    const recalled = await recallInvoiceItems(db, next);
    expect(recalled.rememberedItems).toBe(1);
    expect(recalled.invoice.items[0]).toMatchObject({ description: "Harina de pan", packageSize: "50 lb", unit: "bolsa", quantity: 1, unitPriceCents: 4500, amountCents: 4500 });
    expect((await recallInvoiceItems(db, { ...next, supplier: "Other Vendor" })).rememberedItems).toBe(0);
  });
  it.each([false, true])("does not learn unselected or forged source corrections (remember=%s)", async rememberItems => {
    const { recallInvoiceItems } = await import("../invoiceMemory"), extracted = await recallInvoiceItems(db, invoice());
    const id = await draft(extracted);
    const edited = { ...extracted.invoice, items: extracted.invoice.items.map(i => ({ ...i, ...(rememberItems ? { sourceId: "forged" } : {}), description: "Correction" })) };
    await mutate(capture(id, { invoice: edited, rememberItems }));
    expect((await db.collection("accountingInvoiceMemory").get()).empty).toBe(true);
  });
  it("records an unpaid invoice without spending money, then retains detail on partial payment", async () => {
    const id = await draft(), body = capture(id); await Promise.all([mutate(body), mutate(body)]);
    const d = await server.accountingData(db); expect(d.invoiceDrafts).toHaveLength(0); expect(d.bills).toHaveLength(1); expect(d.bills[0].invoice).toEqual(invoice()); expect((await report()).expenses).toBe(0);
    await mutate(entry({ action: "settle", id: d.bills[0].id, amountCents: 3000 }));
    const paid = await server.accountingData(db); expect(paid.entries[0].invoice?.items[0].description).toBe("Flour"); expect(paid.entries[0].receiptUrl).toContain("saved-original"); expect(paid.bills[0].paidCents).toBe(3000); expect((await report()).expenses).toBe(3000);
  });
  it("records the full reviewed paid invoice once in the selected account", async () => {
    await mutate(capture(await draft(), { mode: "paid", accountId: "cash" })); const d = await server.accountingData(db);
    expect(d.bills).toHaveLength(0); expect(d.entries).toHaveLength(1); expect(entryMovement(d.entries[0], "cash")).toBe(-10000); expect(d.entries[0].invoice).toEqual(invoice()); expect((await report()).expenses).toBe(10000);
  });
  it("protects against two simultaneous captures of the same file", async () => {
    const first = await draft(), second = await draft();
    const results = await Promise.allSettled([mutate(capture(first, { mode: "paid" })), mutate(capture(second, { mode: "paid", invoice: { ...invoice(), number: "different" } }))]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1); expect((await report()).expenses).toBe(10000); expect((await server.accountingData(db)).invoiceDrafts).toHaveLength(1);
  });
  it("recognizes another photo of the same supplier invoice despite punctuation", async () => {
    await mutate(capture(await draft())); const second = await draft({ sha256: "b".repeat(64) });
    await expect(mutate(capture(second, { invoice: { ...invoice(), supplier: "BAKERY SUPPLY", number: "f 123" } }))).rejects.toThrow("ya está registrada");
  });
  it("recognizes a previously entered manual payable", async () => {
    await mutate(entry({ action: "bill", direction: "payable", contact: invoice().supplier, reference: invoice().number, dueDate: "2026-01-20" }));
    await expect(mutate(capture(await draft()))).rejects.toThrow("Ya existe");
  });
  it("requires review and a saved original, and validates invoice dates, money and categories", async () => {
    const id = await draft();
    for (const patch of [{ reviewed: false }, { invoice: { ...invoice(), currency: "CAD" } }, { invoice: { ...invoice(), totalCents: 0 } }, { invoice: { ...invoice(), date: "2099-01-01", dueDate: "" } }, { categoryId: "capital" }, { mode: "paid", paymentDate: "2026-01-09" }]) await expect(mutate(capture(id, patch))).rejects.toThrow();
    await db.doc(`accountingInvoiceDrafts/${id}`).update({ receiptUrl: "" }); await expect(mutate(capture(id))).rejects.toThrow("original"); expect((await report()).expenses).toBe(0);
  });
  it("resumes a failed OCR draft with manually reviewed values and a preserved original", async () => {
    const id = await draft({ status: "failed", invoice: blankInvoice(), error: "Unreadable" }); expect((await server.accountingData(db)).invoiceDrafts?.[0].status).toBe("failed");
    await mutate(capture(id)); expect((await server.accountingData(db)).bills[0].amountCents).toBe(10000);
  });
  it("requires reviewing historical drafts before close and rejects paid entries into closed periods", async () => {
    const id = await draft(); await server.syncLedger(actor, db); await expect(mutate(entry({ action: "close", date: "2026-01-31" }))).rejects.toThrow("facturas pendientes");
    await mutate(entry({ action: "dismiss-invoice", draftId: id })); expect((await server.accountingData(db)).invoiceDrafts).toHaveLength(0);
    await mutate(entry({ action: "close", date: "2026-01-31" })); const next = await draft(); await expect(mutate(capture(next, { mode: "paid" }))).rejects.toThrow("cerrado");
    expect((await db.doc(`accountingInvoiceDrafts/${id}`).get()).data()?.receiptUrl).toContain("saved-original");
  });
});

describe.skipIf(!enabled)("accounting access, atomic postings and corrections", () => {
  it("denies customers, kitchen users and editors both reads and writes", async () => { for (const role of ["customer", "kitchen", "editor", ""]) { expect((await api.GET(req(role))).status).toBe(403); expect((await api.POST(req(role, entry()))).status).toBe(403); } });
  it("rejects malformed, unbalanced, foreign-account and future postings", async () => {
    for (const body of [entry({ amountCents: 0 }), entry({ date: "2026-02-30" }), entry({ date: "2099-01-01" }), entry({ accountId: "missing" }), entry({ categoryId: "capital" }), entry({ kind: "journal", lines: [{ accountId: "bank", debit: 1000, credit: 0 }, { accountId: "sales", debit: 0, credit: 999 }] })]) expect((await api.POST(req("admin", body))).status).toBe(400);
    expect((await db.collection("accountingEntries").get()).size).toBe(0);
  });
  it("posts once when the same payment is submitted concurrently or retried", async () => { const body = entry(); await Promise.all([mutate(body), mutate(body), mutate(body)]); expect((await report()).expenses).toBe(1000); expect((await db.collection("accountingEntries").get()).size).toBe(1); await expect(mutate({ ...body, amountCents: 2000 })).rejects.toThrow("identificador"); });
  it("records a reversal, keeps the original and cannot reverse twice", async () => { const e = await mutate(entry()); await mutate(entry({ action: "reverse", id: e.id, date, reason: "Duplicate" })); const d = await server.accountingData(db); expect(d.entries).toHaveLength(2); expect((await report()).expenses).toBe(0); expect(d.entries.find(r => r.id === e.id)?.reversedBy).toBeTruthy(); await expect(mutate(entry({ action: "reverse", id: e.id, date, reason: "Again" }))).rejects.toThrow(); });
  it("records opening balances once without creating revenue", async () => { await mutate(entry({ action: "opening", accountId: "bank", amountCents: 50000 })); await mutate(entry({ action: "opening", accountId: "credit-card", amountCents: 20000 })); const r = await report(); expect(r.income).toBe(0); expect(r.assets).toBe(50000); expect(r.liabilities).toBe(20000); expect(r.equity).toBe(30000); expect(r.balanced).toBe(true); await expect(mutate(entry({ action: "opening", accountId: "bank", amountCents: 1 }))).rejects.toThrow("apertura"); });
  it("keeps period close and historical corrections serialized", async () => {
    await mutate(entry()); await server.syncLedger(actor, db); await mutate(entry({ action: "close", date: "2026-01-31" }));
    await expect(mutate(entry())).rejects.toThrow("cerrado"); await expect(mutate(entry({ action: "opening", accountId: "bank", amountCents: 500 }))).rejects.toThrow("cerrado");
    await expect(mutate(entry({ action: "reopen", reason: "" }))).rejects.toThrow("motivo"); await mutate(entry({ action: "reopen", reason: "Correct original receipt" })); await mutate(entry()); expect((await report()).expenses).toBe(2000);
  });
});
describe.skipIf(!enabled)("provider bills and other receivables", () => {
  async function bill(direction = "payable") { return mutate(entry({ action: "bill", direction, contact: "Supplier", reference: "INV-123", dueDate: "2026-01-20", amountCents: 10000, categoryId: direction === "payable" ? "ingredients" : "other-income" })); }
  it("rejects new bills using an archived expense category", async () => {
    await db.doc("accountingAccounts/ingredients").update({ archived: true });
    await expect(bill()).rejects.toThrow("categoría activa");
    expect((await db.collection("accountingBills").get()).empty).toBe(true);
    expect((await db.collection("accountingRequests").get()).empty).toBe(true);
  });
  it("does not post an unpaid bill and accepts partial payments once", async () => {
    const b = await bill(); expect((await report()).expenses).toBe(0);
    const body = entry({ action: "settle", id: b.id, amountCents: 3000 });
    // Settle every in-flight request before teardown, even when one fails, so a
    // failed contention test cannot race the next test's database cleanup.
    const results = await Promise.allSettled([mutate(body), mutate(body)]);
    expect(results).toEqual([
      { status: "fulfilled", value: { id: body.requestId } },
      { status: "fulfilled", value: { id: body.requestId } },
    ]);
    await expect(mutate(body)).resolves.toEqual({ id: body.requestId });
    const d = await server.accountingData(db);
    expect(d.entries).toHaveLength(1);
    expect(d.bills[0].paidCents).toBe(3000); expect((await report()).expenses).toBe(3000);
    // A second, distinct installment can finish the bill. Replaying the first
    // request afterwards must still return its original result, not overpay.
    await mutate(entry({ action: "settle", id: b.id, amountCents: 7000 }));
    await expect(mutate(body)).resolves.toEqual({ id: body.requestId });
    const settled = await server.accountingData(db);
    expect(settled.entries).toHaveLength(2);
    expect(settled.bills[0].paidCents).toBe(10000);
    expect((await report()).expenses).toBe(10000);
  });
  it("prevents concurrent overpayment of a supplier", async () => {
    const b = await bill(); const results = await Promise.allSettled([mutate(entry({ action: "settle", id: b.id, amountCents: 7000 })), mutate(entry({ action: "settle", id: b.id, amountCents: 7000 }))]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1); expect((await server.accountingData(db)).bills[0].paidCents).toBe(7000); expect((await report()).expenses).toBe(7000);
  });
  it("reversing an incorrect recorded bill payment restores the open balance", async () => { const b = await bill(); const paid = await mutate(entry({ action: "settle", id: b.id, amountCents: 3000 })); await mutate(entry({ action: "reverse", id: paid.id, reason: "Wrong supplier", date })); expect((await server.accountingData(db)).bills[0].paidCents).toBe(0); expect((await report()).expenses).toBe(0); });
  it("other receivable settlement increases cash and income atomically", async () => { const b = await bill("receivable"); await mutate(entry({ action: "settle", id: b.id, amountCents: 10000 })); const r = await report(); expect(r.income).toBe(10000); expect(r.assets).toBe(10000); expect((await server.accountingData(db)).bills[0].paidCents).toBe(10000); });
});
describe.skipIf(!enabled)("private receipts on accounting writes", () => {
  async function savedReceipt(kind: "receipt" | "invoice" = "receipt", patch: Record<string, unknown> = {}) {
    const id = randomUUID();
    await db.doc(`accountingReceipts/${id}`).set({
      id, kind, status: "ready", createdBy: actor.uid, createdAt: Date.now(), expiresAt: Date.now() + 86_400_000,
      sourcePath: `expense-receipts/${kind}-${id}.jpg`, contentType: "image/jpeg", sourceGeneration: "7",
      snapshotPath: `${kind === "receipt" ? "accounting-receipts" : "accounting-invoices"}/${id}.jpg`,
      generation: "8", sha256: "a".repeat(64), size: 100, ...patch,
    });
    return { id, reference: `nac-${kind}:${id}` };
  }
  const payable = (receiptUrl: unknown) => entry({ action: "bill", direction: "payable", contact: "Supplier", reference: "RECEIPT-1", dueDate: "2026-01-20", receiptUrl });

  it("rejects externally supplied URLs and cross-kind invoice references without posting", async () => {
    for (const receiptUrl of ["https://example.invalid/file", "https://firebasestorage.googleapis.com/v0/b/another-bucket/o/a?token=public", `nac-invoice:${randomUUID()}`, "nac-receipt:invalid"]) {
      await expect(mutate(entry({ receiptUrl }))).rejects.toThrow("Sube el comprobante");
      await expect(mutate(payable(receiptUrl))).rejects.toThrow("Sube el comprobante");
    }
    expect((await db.collection("accountingEntries").get()).empty).toBe(true);
    expect((await db.collection("accountingBills").get()).empty).toBe(true);
    expect((await db.collection("accountingRequests").get()).empty).toBe(true);
  });

  it("requires a completed, valid manifest owned by the uploading admin", async () => {
    const invalid = [
      `nac-receipt:${randomUUID()}`,
      (await savedReceipt("receipt", { status: "uploading" })).reference,
      (await savedReceipt("receipt", { createdBy: "another-admin" })).reference,
      (await savedReceipt("receipt", { snapshotPath: "backups/private.json" })).reference,
      (await savedReceipt("receipt", { sha256: "bad" })).reference,
      (await savedReceipt("receipt", { size: 0 })).reference,
      (await savedReceipt("receipt", { generation: "" })).reference,
    ];
    for (const receiptUrl of invalid) {
      await expect(mutate(entry({ receiptUrl }))).rejects.toBeInstanceOf(server.AccountingError);
      await expect(mutate(payable(receiptUrl))).rejects.toBeInstanceOf(server.AccountingError);
    }
    expect((await db.collection("accountingEntries").get()).empty).toBe(true);
    expect((await db.collection("accountingBills").get()).empty).toBe(true);
  });

  it("posts an uploaded private receipt once and preserves it through payable settlements", async () => {
    const uploaded = await savedReceipt(), body = entry({ receiptUrl: uploaded.reference });
    const results = await Promise.allSettled([mutate(body), mutate(body)]);
    expect(results.map(result => result.status)).toEqual(["fulfilled", "fulfilled"]);
    expect((await db.collection("accountingEntries").get()).size).toBe(1);
    expect((await db.doc(`accountingEntries/${body.requestId}`).get()).data()?.receiptUrl).toBe(uploaded.reference);
    const billReceipt = await savedReceipt(), pending = await mutate(payable(billReceipt.reference));
    const payment = await mutate(entry({ action: "settle", id: pending.id, amountCents: 500 }));
    expect((await db.doc(`accountingEntries/${payment.id}`).get()).data()?.receiptUrl).toBe(billReceipt.reference);
    expect((await db.doc(`accountingBills/${pending.id}`).get()).data()?.paidCents).toBe(500);
    expect((await report()).expenses).toBe(1500);
  });

  it("keeps a historical stored URL when settling an existing payable", async () => {
    const id = randomUUID();
    await db.doc(`accountingBills/${id}`).set({ id, direction: "payable", date, dueDate: "2026-01-20", categoryId: "ingredients", contact: "Historic supplier", description: "Existing purchase", reference: "OLD-1", amountCents: 1000, paidCents: 0, receiptUrl: "https://firebasestorage.googleapis.com/v0/b/existing/o/receipt?token=legacy" });
    const payment = await mutate(entry({ action: "settle", id, amountCents: 1000 }));
    expect((await db.doc(`accountingEntries/${payment.id}`).get()).data()?.receiptUrl).toContain("token=legacy");
  });

  it("binds a private invoice draft to its own finalized original and rejects a mismatched document", async () => {
    const uploaded = await savedReceipt("invoice"), other = await savedReceipt("invoice");
    const invoice: PurchaseInvoice = { ...blankInvoice(), supplier: "Receipt Supplier", number: "R-123", date, dueDate: "2026-01-20", totalCents: 1000, subtotalCents: 1000, items: [{ description: "Flour", quantity: 1, unit: "bag", unitPriceCents: 1000, amountCents: 1000 }] };
    const draftRef = db.doc(`accountingInvoiceDrafts/${uploaded.id}`);
    await draftRef.set({ id: uploaded.id, status: "review", receiptUrl: other.reference, storagePath: `expense-receipts/invoice-${uploaded.id}.jpg`, sha256: "a".repeat(64), createdAt: Date.now(), invoice, warnings: [] });
    const request = entry({ action: "invoice", draftId: uploaded.id, invoice, reviewed: true, mode: "paid", paymentDate: date });
    await expect(mutate(request)).rejects.toBeInstanceOf(server.AccountingError);
    expect((await db.collection("accountingEntries").get()).empty).toBe(true);
    await draftRef.update({ receiptUrl: "nac-invoice:malformed" });
    await expect(mutate(request)).rejects.toBeInstanceOf(server.AccountingError);
    await draftRef.update({ receiptUrl: uploaded.reference, sha256: "b".repeat(64) });
    await expect(mutate(request)).rejects.toBeInstanceOf(server.AccountingError);
    await db.doc(`accountingReceipts/${uploaded.id}`).update({ status: "capturing" });
    await draftRef.update({ sha256: "a".repeat(64) });
    await expect(mutate(request)).rejects.toBeInstanceOf(server.AccountingError);
    await db.doc(`accountingReceipts/${uploaded.id}`).update({ status: "ready" });
    await draftRef.update({ receiptUrl: uploaded.reference });
    const result = await mutate(request);
    expect((await db.doc(`accountingEntries/${result.id}`).get()).data()?.receiptUrl).toBe(uploaded.reference);
    expect((await report()).expenses).toBe(1000);
  });
});
describe.skipIf(!enabled)("bank reconciliation", () => {
  async function importRow(n = -1000, key = "file-1") { await mutate(entry({ action: "import", accountId: "bank", rows: [{ importKey: key, date, description: "Flour", amountCents: n }] })); return (await server.accountingData(db)).statements.find(r => r.id === server.ledgerHash(`bank:${key}`))!; }
  it("importing a statement does not create revenue and the same file is deduplicated", async () => { await importRow(); await importRow(); expect((await server.accountingData(db)).statements).toHaveLength(1); expect((await db.collection("accountingEntries").get()).size).toBe(0); });
  it("keeps legitimate identical rows but flags overlap for review", async () => { await importRow(); const second = await importRow(-1000, "file-2"); expect(second.duplicate).toBe(true); expect((await server.accountingData(db)).statements).toHaveLength(2); });
  it("requires the same signed amount and account, and prevents double matching", async () => {
    const first = await importRow(), second = await importRow(-1000, "file-2"), posted = await mutate(entry());
    const wrong = await mutate(entry({ accountId: "cash" })); await expect(mutate(entry({ action: "match", id: first.id, entryId: wrong.id }))).rejects.toThrow("importe");
    const results = await Promise.allSettled([mutate(entry({ action: "match", id: first.id, entryId: posted.id })), mutate(entry({ action: "match", id: second.id, entryId: posted.id }))]); expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    await expect(mutate(entry({ action: "reverse", id: posted.id, date, reason: "Wrong" }))).rejects.toThrow("conciliación");
  });
  it("registering a missing bank movement and its match is atomic", async () => { const r = await importRow(); await expect(mutate(entry({ amountCents: 999, statementId: r.id }))).rejects.toThrow("importe"); expect((await db.collection("accountingEntries").get()).size).toBe(0); await mutate(entry({ statementId: r.id })); expect((await server.accountingData(db)).statements[0].status).toBe("matched"); expect((await report()).expenses).toBe(1000); });
  it("preserves closed reconciliations and allows safe retries of an existing extract", async () => {
    const row = await importRow(), posted = await mutate(entry());
    await mutate(entry({ action: "match", id: row.id, entryId: posted.id }));
    await server.syncLedger(actor, db); await mutate(entry({ action: "close", date: "2026-01-31" }));
    await expect(mutate(entry({ action: "unmatch", id: row.id }))).rejects.toThrow("cerrado");
    await expect(mutate(entry({ action: "ignore", id: row.id, reason: "Wrong" }))).rejects.toThrow("cerrado");
    await expect(importRow(-1000, "new-file")).rejects.toThrow("cerrado");
    await importRow();
    const data = await server.accountingData(db);
    expect(data.statements).toHaveLength(1); expect(data.statements[0].status).toBe("matched");
    await mutate(entry({ action: "reopen", reason: "Review extract" }));
    await mutate(entry({ action: "unmatch", id: row.id }));
    expect((await server.accountingData(db)).statements[0].status).toBe("pending");
  });
});
describe.skipIf(!enabled)("automatic sources and immutable history", () => {
  it("posts only the remaining external refund on cancellation, once, without editing orders", async () => {
    const cancelledAt = Date.parse("2026-02-02T14:10:00Z");
    await seedOrder({ paymentStatus: "refunded", refundedCents: 6000, cancelledAt });
    const original = (await db.doc("orders/o1").get()).data();
    await db.doc("auditLog/partial").set({ action: "order.refund", createdAt: cancelledAt - 86400000,
      meta: { orderId: "o1", amountCents: 1000, operationId: "1" } });
    expect((await server.syncLedger(actor, db)).issues).toHaveLength(1);
    const event = { action: "order.cancel", createdAt: cancelledAt,
      meta: { orderId: "o1", refunded: true, refundedCents: 5000, operationId: "2" } };
    await db.doc("auditLog/cancel").set(event);
    await db.doc("auditLog/replay").set(event);
    await server.syncLedger(actor, db);
    const data = await server.syncLedger(actor, db);
    expect(data.complete).toBe(true);
    expect(data.issues).toHaveLength(0);
    expect(data.entries).toHaveLength(3);
    expect(data.entries.find(e => e.sourceKey === "refund-total:o1")?.date).toBe("2026-02-02");
    expect((await report()).income).toBe(0);
    expect((await db.doc("orders/o1").get()).data()).toEqual(original);
    await db.doc("auditLog/standalone").set({ action: "order.refund", createdAt: cancelledAt,
      meta: { orderId: "o1", amountCents: 5000, operationId: "2" } });
    await server.syncLedger(actor, db);
    expect((await report()).income).toBe(0);
  });
  it("pairs matching availability holds outside the Stripe window while preserving original entries", async () => {
    await db.doc("accountingAccounts/stripe-hold").delete();
    const description = "Delaying availability of ch_example to 2026-01-24 due to review.";
    const hold = tx({ description, id: "txn_hold", amount: -3368, net: -3368, fee: 0, reporting_category: "advance_funding" });
    const release = tx({ description, id: "txn_release", amount: 3368, net: 3368, fee: 0, reporting_category: "advance" });
    processor.list.mockResolvedValueOnce({ data: [hold], has_more: false });
    expect((await server.syncLedger(actor, db)).issues).toHaveLength(1);
    processor.list.mockResolvedValueOnce({ data: [release], has_more: false });
    const paired = await server.syncLedger(actor, db);
    expect(paired.complete).toBe(true);
    expect(paired.issues).toHaveLength(0);
    expect(paired.entries.filter(e => e.reversedBy)).toHaveLength(2);
    expect(paired.entries.filter(e => entryMovement(e, "stripe-hold"))).toHaveLength(2);
    processor.list.mockResolvedValueOnce({ data: [hold, release], has_more: false });
    expect((await server.syncLedger(actor, db)).entries).toHaveLength(6);
    expect(await report()).toMatchObject({ balanced: true, income: 0, expenses: 0 });
  });
  async function seedOrder(patch: Record<string, unknown> = {}) { await db.doc("orders/o1").set({ orderNum: "NOT-001", customerName: "Example", totalCents: 6000, paidAt: Date.parse(`${date}T17:00Z`), paymentMethod: "zelle", paymentStatus: "paid", ...patch }); }
  it("keeps a confirmed invoice once and reverses only the duplicate order even outside the incremental Stripe window", async () => {
    await seedOrder({ paymentMethod: "other" });
    processor.list.mockResolvedValueOnce({ data: [tx()], has_more: false });
    await server.syncLedger(actor, db);
    expect((await report()).income).toBe(12000);
    const ref = db.doc("orders/o1");
    await ref.update({ stripeInvoiceId: "in_test", stripeInvoiceStatus: "paid", stripeInvoicePaymentSource: "stripe", stripeInvoicePaymentIntentId: "pi_invoice" });
    const before = (await ref.get()).data();
    await server.syncLedger(actor, db);
    const data = await server.syncLedger(actor, db);
    expect(data.issues).toHaveLength(0);
    expect(data.entries).toHaveLength(3);
    const original = data.entries.find(e => e.origin === "order")!;
    expect(data.entries.find(e => e.id === original.reversedBy)?.reversalOf).toBe(original.id);
    expect((await ref.get()).data()).toEqual(before);
    expect(await report()).toMatchObject({ income: 6000, expenses: 204, balanced: true });
  });
  it("does not use an amount match or an unknown invoice source to discard an existing receipt", async () => {
    await seedOrder();
    await server.syncLedger(actor, db);
    await db.doc("orders/o1").update({ stripeInvoiceId: "in_test", stripeInvoiceStatus: "paid", stripeInvoicePaymentSource: "unknown" });
    expect((await server.syncLedger(actor, db)).issues.some(i => i.blocking)).toBe(true);
    await db.doc("orders/o1").update({ stripeInvoicePaymentSource: "stripe", stripeInvoicePaymentIntentId: "pi_invoice" });
    processor.list.mockResolvedValueOnce({ data: [tx({ id: "txn_other", source: { payment_intent: "pi_other" } })], has_more: false });
    const pending = await server.syncLedger(actor, db);
    expect(pending.issues.some(i => i.sourceKey === "card-receipt:o1")).toBe(true);
    expect(pending.entries.some(e => e.reversalOf)).toBe(false);
    await db.doc("orders/o1").update({ stripeInvoicePaymentSource: "external", stripeInvoicePaymentIntentId: null });
    expect((await server.syncLedger(actor, db)).issues).toHaveLength(0);
    expect((await report()).income).toBe(12000);
  });
  it("requires a verified simulation reference, date, method and amount even for a cancelled test-like order", async () => {
    await seedOrder({ paymentStatus: "refunded", cancelledAt: 1, customerName: "PRUEBA ZELLE", totalCents: 4000, paidAt: Date.parse("2026-12-14T17:00Z") });
    const order = (await db.doc("orders/o1").get()).data() as import("../types").Order;
    const ids = new Set([server.ledgerHash(order.orderNum)]);
    expect(server.verifiedSimulation(order, ids)).toBe(true);
    for (const patch of [{ cancelledAt: null }, { totalCents: 4050 }, { tipCents: 1 }, { stripeInvoiceId: "in" }, { paidAt: 1 }, { orderNum: "OTHER" }]) {
      expect(server.verifiedSimulation({ ...order, ...patch }, ids)).toBe(false);
    }
    await server.syncLedger(actor, db);
    expect((await report()).income).toBe(4000);
  });
  it("books Stripe invoice income once despite the paid order and repeat syncs", async () => {
    await seedOrder({ paymentMethod: "card", stripePaymentIntentId: "pi_invoice", stripeInvoiceId: "in_test", stripeInvoiceStatus: "paid" }); processor.list.mockResolvedValue({ data: [tx()], has_more: false });
    await server.syncLedger(actor, db); await server.syncLedger(actor, db); const r = await report(); expect(r.income).toBe(6000); expect(r.expenses).toBe(204); expect(r.balances.find(a => a.id === "stripe")?.balance).toBe(5796); expect(r.period).toHaveLength(1);
  });
  it("flags a paid card order until its processor receipt is actually found", async () => {
    await seedOrder({ paymentMethod: "card", stripePaymentIntentId: "pi_invoice" });
    await server.syncLedger(actor, db);
    expect((await server.accountingData(db)).issues.some(i => i.sourceKey === "card-receipt:o1")).toBe(true);
    await expect(mutate(entry({ action: "close", date: "2026-01-31" }))).rejects.toThrow("revisar");
    processor.list.mockResolvedValueOnce({ data: [tx()], has_more: false });
    await server.syncLedger(actor, db);
    await server.syncLedger(actor, db); // Receipt remains known outside the incremental response.
    expect((await server.accountingData(db)).issues).toHaveLength(0);
    expect((await report()).income).toBe(6000);
  });
  it("a deleted expense is reversed and its trail survives", async () => {
    await db.doc("expenses/e1").set({ date, category: "Ingredientes", note: "Flour", amountCents: 1000 }); await server.syncLedger(actor, db); await db.doc("expenses/e1").delete(); await server.syncLedger(actor, db); expect((await report()).expenses).toBe(0); expect((await server.accountingData(db)).entries).toHaveLength(2);
  });
  it("reclassification fixes the unknown account once and remains stable through sync", async () => {
    await db.doc("expenses/e1").set({ date, category: "Ingredientes", note: "Flour", amountCents: 1000 }); await server.syncLedger(actor, db); expect((await server.accountingData(db)).issues).toHaveLength(1);
    await expect(mutate(entry({ action: "classify", sourceKey: "expense:e1", accountId: "sales" }))).rejects.toThrow("cuenta");
    await mutate(entry({ action: "classify", sourceKey: "expense:e1", accountId: "bank" })); await server.syncLedger(actor, db); await server.syncLedger(actor, db);
    const d = await server.accountingData(db); expect(d.issues).toHaveLength(0); expect(d.entries).toHaveLength(3); expect((await report()).expenses).toBe(1000); expect((await report()).balances.find(a => a.id === "bank")?.balance).toBe(-1000);
  });
  it("source corrections invalidate old bank matches and preserve the original journal", async () => {
    await seedOrder(); await server.syncLedger(actor, db); const first = (await server.accountingData(db)).entries[0];
    await mutate(entry({ action: "import", accountId: "bank", rows: [{ importKey: "f1", date, description: "Zelle", amountCents: 6000 }] })); const s = (await server.accountingData(db)).statements[0]; await mutate(entry({ action: "match", id: s.id, entryId: first.id }));
    await db.doc("orders/o1").update({ tipCents: 500 }); await server.syncLedger(actor, db); const d = await server.accountingData(db); expect(d.entries).toHaveLength(3); expect(d.statements[0].status).toBe("pending"); expect((await report()).income).toBe(6500);
  });
  it("remembers only reviewed warnings, preserving the original evidence and close checks", async () => {
    await seedOrder({ paidAt: null, refundedCents: 1000 });
    await mutate(entry());
    const before = await server.syncLedger(actor, db);
    expect(before.issues).toHaveLength(2);
    const items = before.issues.map(({ id, reviewVersion }) => ({ id, reviewVersion }));
    const body = { requestId: randomUUID(), action: "review-issues", reviewed: true, items };
    expect((await api.POST(req("visitor", body))).status).toBe(403);
    await expect(mutate({ ...body, items: [items[0], items[0]] })).rejects.toThrow("repetidos");
    await expect(mutate({ ...body, items: [items[0], { ...items[1], reviewVersion: "obsolete" }] })).rejects.toThrow("cambiaron");
    expect((await server.accountingData(db)).issues.every(i => !i.reviewedAt)).toBe(true);
    expect((await api.POST(req("admin", body))).ok).toBe(true);
    await mutate(body);
    await expect(mutate({ ...body, requestId: randomUUID() })).rejects.toThrow("cambiaron");
    const saved = await server.accountingData(db);
    expect(saved.issues.every(i => i.reviewedAt && i.blocking)).toBe(true);
    expect(saved.config.revision).toBe(before.config.revision + 1);
    expect(saved.entries).toEqual(before.entries);
    expect((await db.doc("accountingRequests/" + body.requestId).get()).data()?.issueIds).toEqual(items.map(i => i.id));
    const again = await server.syncLedger(actor, db);
    expect(again.issues.map(i => i.reviewedAt)).toEqual(saved.issues.map(i => i.reviewedAt));
    await expect(mutate(entry({ action: "close", date: "2026-01-31" }))).rejects.toThrow("revisar");
    await mutate({ ...body, requestId: randomUUID(), reviewed: false, items: [again.issues[0]] });
    const reopened = await server.accountingData(db);
    expect(reopened.issues.filter(i => i.reviewedAt)).toHaveLength(1);
    await db.doc("orders/o1").update({ refundedCents: 2000 });
    await expect(mutate({ ...body, requestId: randomUUID(), items: [reopened.issues[0]] })).rejects.toThrow("cambiaron");
    const changed = await server.syncLedger(actor, db);
    expect(changed.issues).toHaveLength(2);
    expect(changed.issues.every(i => !i.reviewedAt)).toBe(true);
  });
  it("keeps legacy reviews across sync but resurfaces changed, new and recurring issues", async () => {
    const ref = db.doc("expenses/legacy");
    await ref.set({ date, category: "Ingredientes", note: "Flour", amountCents: 1000 });
    const first = (await server.syncLedger(actor, db)).issues[0];
    await db.doc("accountingIssues/" + first.id).set({ id: first.id, sourceKey: first.sourceKey, blocking: true, message: first.message });
    const mark = async () => mutate({ requestId: randomUUID(), action: "review-issues", reviewed: true, items: (await server.accountingData(db)).issues });
    await mark();
    await seedOrder({ paidAt: null });
    const mixed = await server.syncLedger(actor, db);
    expect(mixed.issues.filter(i => i.reviewedAt).map(i => i.id)).toEqual([first.id]);
    expect(mixed.issues.some(i => !i.reviewedAt)).toBe(true);
    await ref.update({ amountCents: 1100 });
    expect((await server.syncLedger(actor, db)).issues.every(i => !i.reviewedAt)).toBe(true);
    await mark();
    await ref.update({ paymentAccountId: "bank" });
    expect((await server.syncLedger(actor, db)).issues.some(i => i.id === first.id)).toBe(false);
    await ref.update({ paymentAccountId: null });
    expect((await server.syncLedger(actor, db)).issues.find(i => i.id === first.id)?.reviewedAt).toBeUndefined();
  });
  it("closed-month source edits become visible issues without rewriting the closed books", async () => {
    await seedOrder(); await server.syncLedger(actor, db); await mutate(entry({ action: "close", date: "2026-01-31" })); await db.doc("orders/o1").update({ tipCents: 500 });
    await server.syncLedger(actor, db); expect((await report()).income).toBe(6000); expect((await server.accountingData(db)).issues[0].message).toContain("cerrado");
    await mutate(entry({ action: "reopen", reason: "Correct tip" })); await server.syncLedger(actor, db); expect((await report()).income).toBe(6500); expect((await server.accountingData(db)).issues).toHaveLength(0);
  });
  it("preserves uncertainty for missing payment dates and missing refund history", async () => {
    await seedOrder({ paidAt: null, refundedCents: 1000 }); await server.syncLedger(actor, db); const d = await server.accountingData(db); expect(d.issues).toHaveLength(2); expect(d.entries).toHaveLength(0); await expect(mutate(entry({ action: "close", date: "2026-01-31" }))).rejects.toThrow("revisar");
  });
  it("never claims a full report or imports partial Stripe pages when Stripe fails", async () => {
    processor.list.mockResolvedValueOnce({ data: [tx()], has_more: true }).mockRejectedValueOnce(new Error("unavailable")); await server.syncLedger(actor, db); const d = await server.accountingData(db); expect(d.complete).toBe(false); expect(d.config.lastSyncError).toContain("Stripe"); expect(d.entries).toHaveLength(0); await expect(mutate(entry({ action: "close", date: "2026-01-31" }))).rejects.toThrow("Actualiza");
  });
  it("reads later Stripe pages instead of silently dropping older receipts", async () => {
    processor.list.mockResolvedValueOnce({ data: [tx({ id: "txn_first" })], has_more: true }).mockResolvedValueOnce({ data: [tx({ id: "txn_second" })], has_more: false }); await server.syncLedger(actor, db); expect((await report()).income).toBe(12000); expect(processor.list.mock.calls[1][0]).toMatchObject({ starting_after: "txn_first" });
  });
  it("reads the earlier Stripe history after changing the start of an empty ledger", async () => {
    await db.doc("accountingConfig/main").update({ startDate: "2026-08-01" });
    await server.syncLedger(actor, db);
    await mutate(entry({ action: "config", startDate: "2026-01-01" }));
    processor.list.mockResolvedValue({ data: [tx()], has_more: false });
    await server.syncLedger(actor, db);
    expect(processor.list.mock.lastCall?.[0]).toMatchObject({ created: { gte: Date.parse("2026-01-01T05:00Z") / 1000 } });
    expect((await report()).income).toBe(6000);
  });
});


describe.skipIf(!enabled)("ingredient cost linking transactions", () => {
  it("persists private estimates with version checks and leaves original purchase amounts intact", async () => {
    const { mutateIngredient, ingredientData } = await import("../ingredientCostsServer");
    const { ingredientHistory } = await import("../ingredientCosts");
    const { emptyValues } = await import("../productCosts");
    const input = { action: "profitSettings", version: 0, base: "box", values: { ...emptyValues(), delivery: 2.75 } };
    await expect(mutateIngredient(input, actor, db)).rejects.toThrow("presentación");
    await db.doc("costPackagingPresentations/box").set({ pieces: 12 });
    await mutateIngredient(input, actor, db);
    expect((await ingredientData(db)).profile).toEqual({ base: "box", version: 1, values: input.values });
    await expect(mutateIngredient(input, actor, db)).rejects.toThrow("cambiaron");
    await expect(mutateIngredient({ ...input, values: { ...input.values, delivery: -1 } }, actor, db)).rejects.toThrow("importes");
    const { id } = await mutateIngredient({ action: "create", name: "Test", baseUnit: "g" }, actor, db);
    const invoice = { ...blankInvoice(), date, items: [{ quantity: 2, description: "Item", unit: "bag", unitPriceCents: null, amountCents: 500 }] };
    const ref = db.doc("accountingBills/fixture");
    await ref.set({ direction: "payable", invoice });
    const link = { action: "link", sourceType: "bill", sourceId: "fixture", lineIndex: 0, ingredientId: id, content: 1, contentUnit: "lb", version: 0 };
    await mutateIngredient(link, actor, db);
    await mutateIngredient({ ...link, perPackage: true, version: 1 }, actor, db);
    const data = await ingredientData(db);
    expect(ingredientHistory(data.ingredients[0], data.links, [{ sourceType: "bill", sourceId: "fixture", invoice }])[0].amountCents).toBe(1000);
    expect((await ref.get()).data()?.invoice).toEqual(invoice);
    expect((await db.collection("accountingEntries").get()).size).toBe(0);
  });
  it("uses recorded invoice values, rejects stale edits and allows safe retry and unlink", async () => {
    const { mutateIngredient, ingredientData } = await import("../ingredientCostsServer");
    const { ingredientHistory, invoiceCostSources } = await import("../ingredientCosts");
    const made = await mutateIngredient({ action: "create", name: "Flour", baseUnit: "g" }, actor, db);
    expect(await mutateIngredient({ action: "create", name: "Flour", baseUnit: "g" }, actor, db)).toEqual(made);
    await expect(mutateIngredient({ action: "create", name: "Flour", baseUnit: "ml" }, actor, db)).rejects.toThrow("otra unidad");
    const inv = { ...blankInvoice(), supplier: "Test", date, totalCents: 2300, items: [{ description: "Flour", quantity: 1, unit: "bag", unitPriceCents: 2300, amountCents: 2300 }] };
    await db.doc("accountingBills/cost-test").set({ id: "cost-test", direction: "payable", invoice: inv });
    const input = { action: "link", sourceType: "bill", sourceId: "cost-test", lineIndex: 0, ingredientId: made.id, content: 50, contentUnit: "lb", version: 0, amountCents: 1 };
    await mutateIngredient(input, actor, db); await mutateIngredient(input, actor, db);
    const catalog = await ingredientData(db); expect(catalog.links).toHaveLength(1); expect(catalog.links[0].version).toBe(1);
    expect(ingredientHistory(catalog.ingredients[0], catalog.links, [{ sourceType: "bill", sourceId: "cost-test", invoice: inv }])[0].amountCents).toBe(2300);
    await expect(mutateIngredient({ ...input, content: 10 }, actor, db)).rejects.toThrow("cambió");
    await expect(mutateIngredient({ ...input, contentUnit: "l", version: 1 }, actor, db)).rejects.toThrow("misma medida");
    await db.doc("accountingBills/cost-test").update({ cancelledAt: 1 });
    await expect(mutateIngredient({ ...input, content: 10, version: 1 }, actor, db)).rejects.toThrow("no están disponibles");
    expect(invoiceCostSources({ entries: [], bills: [{ ...(await db.doc("accountingBills/cost-test").get()).data(), id: "cost-test" } as never] })).toEqual([]);
    await mutateIngredient({ ...input, ingredientId: null, version: 1 }, actor, db);
    expect((await ingredientData(db)).links[0].ingredientId).toBeNull();
  });
  it("does not link unpaid drafts, payment copies or a charge to an ingredient", async () => {
    const { mutateIngredient } = await import("../ingredientCostsServer");
    const made = await mutateIngredient({ action: "create", name: "Milk", baseUnit: "ml" }, actor, db);
    const input = { action: "link", sourceType: "entry", sourceId: "missing", lineIndex: 0, ingredientId: made.id, content: 1, contentUnit: "gal", version: 0 };
    await expect(mutateIngredient(input, actor, db)).rejects.toThrow();
    await db.doc("accountingEntries/missing").set({ kind: "expense", origin: "bill", invoice: { ...blankInvoice(), items: [{ quantity: 1, amountCents: 300 }] } });
    await expect(mutateIngredient(input, actor, db)).rejects.toThrow();
    await db.doc("accountingEntries/missing").update({ origin: "manual", "invoice.items": [{ quantity: 1, amountCents: 300, kind: "charge" }] });
    await expect(mutateIngredient(input, actor, db)).rejects.toThrow("producto");
  });
});

describe.skipIf(!enabled)("persistent cost recipes", () => {
  it("loads purchase sources completely even before sales synchronization", async () => {
    const data = await server.accountingData(db);
    expect(data.complete).toBe(false);
    expect(data.purchaseSourcesComplete).toBe(true);
    await db.doc("accountingConfig/main").update({ lastSyncError: "Stripe unavailable", complete: false });
    expect((await server.accountingData(db)).purchaseSourcesComplete).toBe(true);
  });
  it("persists explicit conversions and rejects a mismatched purchase unit", async () => {
    const { mutateIngredient, ingredientData } = await import("../ingredientCostsServer");
    const made = await mutateIngredient({ action: "create", name: "Example Milk", baseUnit: "ml" }, actor, db);
    const input = { action: "recipe", id: "conversion-test", name: "Example", yieldUnits: 32, version: 0, lines: [{ ingredientId: made.id, quantity: 450, unit: "g", note: "", conversion: { baseUnit: "ml", recipeUnitsPerBaseUnit: 1.03 } }] };
    await mutateIngredient(input, actor, db);
    expect((await ingredientData(db)).recipes![0].lines).toEqual(input.lines);
    await expect(mutateIngredient({ ...input, version: 1, lines: [{ ...input.lines[0], conversion: { baseUnit: "unit", recipeUnitsPerBaseUnit: 50 } }] }, actor, db)).rejects.toThrow("equivalencia");
  });
  it("saves exact quantities and yield once, validates ingredient references and rejects concurrent edits", async () => {
    const { mutateIngredient, ingredientData } = await import("../ingredientCostsServer");
    const made = await mutateIngredient({ action: "create", name: "Example Butter", baseUnit: "g" }, actor, db);
    const input = { action: "recipe", id: "recipe-test", name: "Example batch", yieldUnits: 32, version: 0, lines: [{ ingredientId: made.id, quantity: 120, unit: "g", note: "Dough" }, { ingredientId: made.id, quantity: 350, unit: "g", note: "Lamination" }] };
    await mutateIngredient(input, actor, db); await mutateIngredient(input, actor, db);
    const saved = (await ingredientData(db)).recipes!;
    expect(saved).toHaveLength(1); expect(saved[0]).toMatchObject({ yieldUnits: 32, version: 1, lines: input.lines });
    await expect(mutateIngredient({ ...input, yieldUnits: 33 }, actor, db)).rejects.toThrow("cambió");
    await expect(mutateIngredient({ ...input, id: "missing", lines: [{ ...input.lines[0], ingredientId: "missing" }] }, actor, db)).rejects.toThrow("ingrediente");
    await mutateIngredient({ ...input, version: 1, yieldUnits: 30 }, actor, db);
    expect((await ingredientData(db)).recipes![0].yieldUnits).toBe(30);
  });
});

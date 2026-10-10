import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerReport } from "../accounting";
import { blankInvoice, type InvoiceRecordRef, type PurchaseInvoice } from "../purchaseInvoice";
import { ingredientHistory, invoiceCostSources, latestIngredientCost } from "../ingredientCosts";
import { latestPackagingCost, packagingHistory } from "../packagingCosts";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/stripe", () => ({ stripe: { balanceTransactions: { list: vi.fn() } } }));
vi.mock("@/lib/audit", () => ({ auditLog: vi.fn() }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => {
  if (!enabled) throw new Error("Local Firestore emulator required");
  return getFirestore(getApps().find(a => a.name === "invoice-corrections") ?? initializeApp({ projectId: "demo-nac-invoice-corrections" }, "invoice-corrections"));
} }));
let db: FirebaseFirestore.Firestore, server: typeof import("../accountingServer");
const actor = { uid: "test-admin" }, date = "2026-01-10";
const invoice = (): PurchaseInvoice => ({ ...blankInvoice(), supplier: "Test Bakery Supply", number: "F-123", date, dueDate: "2026-01-20", subtotalCents: 8000, totalCents: 8000, items: [
  { description: "Flour", quantity: 2, unit: "bag", packageSize: "10 kg", productCode: "F1", unitPriceCents: 3000, amountCents: 6000 },
  { description: "Boxes", quantity: 1, unit: "case", packageSize: "100 units", productCode: "B1", unitPriceCents: 2000, amountCents: 2000 },
] });
const mutate = (body: Record<string, unknown>) => server.mutateLedger({ requestId: randomUUID(), ...body }, actor, db);
const capture = (draftId: string, patch: Record<string, unknown> = {}) => ({ action: "invoice", draftId, invoice: invoice(), reviewed: true, mode: "paid", paymentDate: date, categoryId: "ingredients", accountId: "bank", ...patch });
async function draft(patch: Record<string, unknown> = {}) {
  const id = randomUUID();
  await db.doc(`accountingInvoiceDrafts/${id}`).set({ id, status: "review", receiptUrl: "https://example.test/original", storagePath: "accounting-invoices/original.jpg", sha256: "a".repeat(64), createdAt: 0, warnings: [], invoice: invoice(), ...patch });
  return id;
}
const recordPath = (source: InvoiceRecordRef) => `${source.sourceType === "entry" ? "accountingEntries" : "accountingBills"}/${source.sourceId}`;
const inactive = async (source: InvoiceRecordRef) => mutate({ action: source.sourceType === "entry" ? "reverse" : "cancel-bill", id: source.sourceId, reason: "Correct transcribed price", date });
const prepare = async (source: InvoiceRecordRef, extra: Record<string, unknown> = {}) => mutate({ action: "correct-invoice", sourceType: source.sourceType, id: source.sourceId, ...extra });
async function original(mode: "paid" | "payable") {
  const draftId = await draft(), posted = await mutate(capture(draftId, { mode }));
  return { draftId, source: { sourceType: mode === "paid" ? "entry" : "bill", sourceId: posted.id! } as InvoiceRecordRef };
}
beforeAll(async () => { if (!enabled) return; db = (await import("../firebase/admin")).adminDb(); server = await import("../accountingServer"); });
beforeEach(async () => {
  if (!enabled) return;
  for (const collection of await db.listCollections()) await db.recursiveDelete(collection);
  await server.initializeLedger(db); await db.doc("accountingConfig/main").update({ startDate: "2026-01-01" });
});

describe.skipIf(!enabled)("invoice replacements are atomic and preserve purchase history", () => {
  it.each(["paid", "payable"] as const)("replaces an inactive %s invoice using its original and only one new purchase", async mode => {
    const { source, draftId } = await original(mode);
    await expect(prepare(source)).rejects.toThrow("Solo puedes reemplazar");
    await inactive(source);
    // Legacy captured records have no direct draft pointer; recover their archive.
    const { FieldValue } = await import("firebase-admin/firestore");
    await db.doc(recordPath(source)).update({ invoiceDraftId: FieldValue.delete() });
    const prepared = await prepare(source), correction = (await db.doc(`accountingInvoiceDrafts/${prepared.id}`).get()).data()!;
    expect(correction).toMatchObject({ status: "review", replacementOf: source, originalDraftId: draftId, sha256: "a".repeat(64), invoice: invoice() });
    expect(await prepare(source)).toEqual(prepared);
    const updated = invoice(); updated.items[0] = { ...updated.items[0], unitPriceCents: 3500, amountCents: 7000 }; updated.subtotalCents = updated.totalCents = 9000;
    const requestId = randomUUID(), body = capture(prepared.id!, { invoice: updated, mode, requestId });
    const replacement = await mutate(body);
    expect(await mutate(body)).toEqual(replacement);
    const data = await server.accountingData(db), current = invoiceCostSources(data);
    expect(current).toHaveLength(1); expect(current[0].sourceId).toBe(replacement.id); expect(current[0].invoice.totalCents).toBe(9000);
    expect((await db.doc(recordPath(source)).get()).data()).toMatchObject({ replacedBy: { sourceType: source.sourceType, sourceId: replacement.id }, invoice: invoice() });
    expect((await db.doc(recordPath({ ...source, sourceId: replacement.id! })).get()).data()).toMatchObject({ replacementOf: source, invoiceDraftId: prepared.id });
    expect((await db.doc(`accountingInvoiceDrafts/${draftId}`).get()).data()).toMatchObject({ status: "posted", postedId: source.sourceId, invoice: invoice() });
    const keys = await db.collection("accountingInvoiceKeys").get(); expect(keys.size).toBe(2); expect(keys.docs.every(d => d.data().recordId === replacement.id)).toBe(true);
    expect(ledgerReport(data.accounts, data.entries, "2026-01-01", "2026-12-31").expenses).toBe(mode === "paid" ? 9000 : 0);
    await expect(prepare(source)).rejects.toThrow("otra corrección");
    await expect(mutate(capture(await draft({ sha256: "b".repeat(64) })))).rejects.toThrow("ya está registrada");
  });

  it("deduplicates concurrent correction drafts and rejects two distinct postings", async () => {
    const { source } = await original("paid"); await inactive(source);
    const preparations = await Promise.allSettled([prepare(source), prepare(source)]);
    expect(preparations.every(r => r.status === "fulfilled")).toBe(true);
    const drafts = (await server.accountingData(db)).invoiceDrafts!; expect(drafts).toHaveLength(1);
    expect(preparations.map(r => r.status === "fulfilled" ? r.value.id : "error")).toEqual([drafts[0].id, drafts[0].id]);
    const postings = await Promise.allSettled([mutate(capture(drafts[0].id)), mutate(capture(drafts[0].id))]);
    expect(postings.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const data = await server.accountingData(db); expect(invoiceCostSources(data)).toHaveLength(1); expect(data.entries).toHaveLength(3);
  });

  it("can discard and restart a correction without making its stale draft usable", async () => {
    const { source } = await original("payable"); await inactive(source);
    const first = await prepare(source); await mutate({ action: "dismiss-invoice", draftId: first.id });
    const second = await prepare(source); expect(second.id).not.toBe(first.id);
    await expect(mutate(capture(first.id!))).rejects.toThrow("ya fue registrada");
    await mutate(capture(second.id!)); expect(invoiceCostSources(await server.accountingData(db))).toHaveLength(1);
  });

  it("resolves an uploaded duplicate through an explicit correction and retires that duplicate draft", async () => {
    const { source } = await original("paid"); await inactive(source);
    const duplicateDraftId = await draft({ duplicateId: source.sourceId, duplicateKind: "file" });
    await expect(mutate(capture(duplicateDraftId))).rejects.toThrow("ya está registrada");
    const prepared = await prepare(source, { duplicateDraftId });
    expect((await db.doc(`accountingInvoiceDrafts/${duplicateDraftId}`).get()).data()).toMatchObject({ status: "dismissed", correctionDraftId: prepared.id });
    expect((await server.accountingData(db)).invoiceDrafts).toHaveLength(1);
  });

  it("never takes another invoice's uniqueness key, and only releases an incorrect old number", async () => {
    const { source } = await original("paid");
    const other = { ...invoice(), number: "F-OTHER" };
    await mutate(capture(await draft({ sha256: "b".repeat(64), invoice: other }), { invoice: other }));
    await inactive(source); const correction = await prepare(source);
    await expect(mutate(capture(correction.id!, { invoice: other }))).rejects.toThrow("ya está registrada");
    expect((await db.doc(recordPath(source)).get()).data()?.replacedBy).toBeUndefined();
    const corrected = { ...invoice(), number: "F-CORRECT" };
    await mutate(capture(correction.id!, { invoice: corrected }));
    expect((await db.doc(`accountingInvoiceKeys/${server.ledgerHash("number:testbakerysupply:f123")}`).get()).exists).toBe(false);
    await mutate(capture(await draft({ sha256: "c".repeat(64) })));
    await expect(mutate(capture(await draft({ invoice: { ...invoice(), number: "ANOTHER" } }), { invoice: { ...invoice(), number: "ANOTHER" } }))).rejects.toThrow("ya está registrada");
  });

  it("keeps paid-bill and closed-period safeguards when preparing a replacement", async () => {
    const { source } = await original("payable");
    const payment = await mutate({ action: "settle", id: source.sourceId, amountCents: 1000, accountId: "bank", date });
    await expect(inactive(source)).rejects.toThrow("sin pagos");
    await expect(prepare(source)).rejects.toThrow("Solo puedes reemplazar");
    await mutate({ action: "reverse", id: payment.id, reason: "Wrong payment", date });
    await expect(prepare({ sourceType: "entry", sourceId: payment.id! })).rejects.toThrow("Solo puedes reemplazar");
    await inactive(source); const correction = await prepare(source);
    await db.doc("accountingConfig/main").update({ closedThrough: "2026-01-31" });
    await expect(mutate(capture(correction.id!))).rejects.toThrow("cerrado");
    expect(invoiceCostSources(await server.accountingData(db))).toHaveLength(0);
  });
});

describe.skipIf(!enabled)("corrected purchases remain one source for ingredients and packaging", () => {
  it.each(["paid", "payable"] as const)("transfers %s invoice links across payment modes and reordered products without duplicating costs", async mode => {
    const { mutateIngredient, ingredientData } = await import("../ingredientCostsServer");
    const { mutatePackaging, packagingData } = await import("../packagingCostsServer");
    const ingredient = await mutateIngredient({ action: "create", name: "Test flour", baseUnit: "g" }, actor, db);
    const material = await mutatePackaging({ action: "material", name: "Test box" }, actor, db);
    const { source } = await original(mode);
    await mutateIngredient({ action: "link", ...source, lineIndex: 0, ingredientId: ingredient.id, content: 10, contentUnit: "kg", version: 0 }, actor, db);
    await mutatePackaging({ action: "link", ...source, lineIndex: 1, materialId: material.id, unitsPerPurchaseUnit: 100, version: 0 }, actor, db);
    await inactive(source); const correction = await prepare(source);
    const updated = invoice(); updated.items = [{ ...updated.items[1], unitPriceCents: 2500, amountCents: 2500 }, { ...updated.items[0], unitPriceCents: 4000, amountCents: 8000 }]; updated.subtotalCents = updated.totalCents = 10500;
    const replaced = await mutate(capture(correction.id!, { invoice: updated, mode: mode === "paid" ? "payable" : "paid" }));
    expect(replaced).toMatchObject({ preservedCostLinks: 2, costLinksToReview: 0 });
    const sources = invoiceCostSources(await server.accountingData(db)), ingredients = await ingredientData(db), packaging = await packagingData(db);
    expect(sources).toHaveLength(1); expect(ingredients.links).toHaveLength(2); expect(packaging.links).toHaveLength(2);
    const foodHistory = ingredientHistory(ingredients.ingredients[0], ingredients.links, sources), boxHistory = packagingHistory(material.id, packaging.links, sources);
    expect(foodHistory).toHaveLength(1); expect(foodHistory[0].link).toMatchObject({ sourceId: replaced.id, lineIndex: 1 }); expect(latestIngredientCost(foodHistory)?.centsPerBase).toBe(0.4);
    expect(boxHistory).toHaveLength(1); expect(boxHistory[0].link).toMatchObject({ sourceId: replaced.id, lineIndex: 0 }); expect(latestPackagingCost(boxHistory)?.centsPerUnit).toBe(25);
    if (mode === "paid") {
      await mutate({ action: "settle", id: replaced.id, amountCents: 1000, accountId: "bank", date });
      expect(invoiceCostSources(await server.accountingData(db))).toHaveLength(1);
    }
  });

  it("requires review of changed package sizes and removed products instead of applying old conversions", async () => {
    const { mutateIngredient, ingredientData } = await import("../ingredientCostsServer");
    const { mutatePackaging, packagingData } = await import("../packagingCostsServer");
    const ingredient = await mutateIngredient({ action: "create", name: "Test flour", baseUnit: "g" }, actor, db);
    const material = await mutatePackaging({ action: "material", name: "Test box" }, actor, db);
    const { source } = await original("paid");
    await mutateIngredient({ action: "link", ...source, lineIndex: 0, ingredientId: ingredient.id, content: 10, contentUnit: "kg", version: 0 }, actor, db);
    await mutatePackaging({ action: "link", ...source, lineIndex: 1, materialId: material.id, unitsPerPurchaseUnit: 100, version: 0 }, actor, db);
    await inactive(source); const correction = await prepare(source);
    const updated = invoice(); updated.items = [{ ...updated.items[0], packageSize: "5 kg" }]; updated.subtotalCents = updated.totalCents = 6000;
    expect(await mutate(capture(correction.id!, { invoice: updated }))).toMatchObject({ preservedCostLinks: 0, costLinksToReview: 2 });
    const sources = invoiceCostSources(await server.accountingData(db)), ingredients = await ingredientData(db), packaging = await packagingData(db);
    expect(ingredientHistory(ingredients.ingredients[0], ingredients.links, sources)).toEqual([]);
    expect(packagingHistory(material.id, packaging.links, sources)).toEqual([]);
    expect(ingredients.links).toHaveLength(1); expect(packaging.links).toHaveLength(1);
  });
});

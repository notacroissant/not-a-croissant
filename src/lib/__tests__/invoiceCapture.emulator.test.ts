import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { visionFailure } from "../invoiceReadError";
vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const mocks = vi.hoisted(() => ({ read: vi.fn(), structured: vi.fn(), file: vi.fn(), url: vi.fn() }));
vi.mock("../documentInvoiceServer", () => ({ readStructuredInvoice: mocks.structured }));
vi.mock("../invoiceOcr", () => ({ readInvoiceDocument: mocks.read }));
vi.mock("firebase-admin/storage", () => ({ getDownloadURL: mocks.url }));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => { if (!enabled) throw new Error("Emulator required"); return getFirestore(getApps().find(a => a.name === "invoice-capture") ?? initializeApp({ projectId: "demo-nac-invoice-capture" }, "invoice-capture")); },
  adminBucket: () => ({ file: mocks.file }),
}));
let db: FirebaseFirestore.Firestore, scan: typeof import("../invoiceCaptureServer").scanPurchaseInvoice;
const bytes = Buffer.from([255, 216, 255, 224, ...Buffer.from("synthetic original file")]), sha256 = createHash("sha256").update(bytes).digest("hex");
const source = { getMetadata: vi.fn(), download: vi.fn() }, snapshot = { getMetadata: vi.fn(), download: vi.fn(), save: vi.fn() };
const text = "Supplier: Bakery Supply\nInvoice # INV-1\nDate 01/10/2026\nButter 2 $20.00 $40.00\nTotal $40.00";
const path = (id: string) => `expense-receipts/invoice-${id}.jpg`;
beforeAll(async () => {
  if (!enabled) return;
  db = (await import("../firebase/admin")).adminDb();
  const implementation = (await import("../invoiceCaptureServer")).scanPurchaseInvoice;
  scan = async (id, storagePath, actorUid, retry, connection) => {
    // Archive fixtures represent the separate, tested private-upload endpoint.
    const manifest = db.doc(`accountingReceipts/${id}`);
    try { await manifest.create({ id, kind: "invoice", status: "ready", createdBy: actorUid, createdAt: Date.now(), expiresAt: Date.now() + 30000,
      sourcePath: storagePath, contentType: "image/jpeg", sourceGeneration: "7", snapshotPath: `accounting-invoices/${id}.jpg`, generation: "9", sha256, size: bytes.length }); }
    catch (error) { if (Number((error as { code?: number }).code) !== 6) throw error; }
    return implementation(id, storagePath, actorUid, retry, connection);
  };
});
beforeEach(async () => {
  if (!enabled) return; for (const col of await db.listCollections()) await db.recursiveDelete(col); vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {}); vi.spyOn(console, "info").mockImplementation(() => {});
  mocks.read.mockResolvedValue(text); mocks.url.mockResolvedValue("https://example.com/immutable-original"); mocks.file.mockImplementation((name: string) => name.startsWith("accounting-invoices/") ? snapshot : source);
  source.getMetadata.mockResolvedValue([{ contentType: "image/jpeg", size: bytes.length, generation: "7" }]); source.download.mockResolvedValue([bytes]);
  snapshot.save.mockResolvedValue(undefined); snapshot.download.mockResolvedValue([bytes]); snapshot.getMetadata.mockResolvedValue([{ contentType: "image/jpeg", size: bytes.length, generation: "9", metadata: { sha256 } }]);
});
afterEach(() => vi.restoreAllMocks());
describe.skipIf(!enabled)("durable invoice capture", () => {
  it("uses the configured specialist and only rereads a finished draft on explicit retry", async () => {
    const processor = "projects/example-project/locations/us/processors/test";
    await db.doc("accountingInvoiceReader/main").set({ enabled: true, processor });
    mocks.structured.mockResolvedValue({ invoice: (await import("../purchaseInvoice")).parsePurchaseInvoice(text), notes: ["Check quantity"] });
    const id = randomUUID(), first = await scan(id, path(id), "admin", false, db);
    expect(first.reader).toBe("document_ai"); expect(first.reviewNotes).toEqual(["Check quantity"]);
    expect(first.sourceItems?.[0].sourceId).toBeTruthy(); expect(mocks.read).not.toHaveBeenCalled();
    await scan(id, path(id), "admin", false, db); expect(mocks.structured).toHaveBeenCalledTimes(1);
    await scan(id, path(id), "admin", true, db); expect(mocks.structured).toHaveBeenCalledTimes(2);
    expect(mocks.structured).toHaveBeenCalledWith(bytes, "image/jpeg", processor);
  });
  it("does not silently buy a second provider read if the specialist fails", async () => {
    await db.doc("accountingInvoiceReader/main").set({ enabled: true, processor: "projects/example-project/locations/us/processors/test" });
    mocks.structured.mockRejectedValue(new Error("provider failure"));
    const id = randomUUID(), draft = await scan(id, path(id), "admin", false, db);
    expect(draft.status).toBe("failed"); expect(draft.receiptUrl).toBeTruthy(); expect(mocks.read).not.toHaveBeenCalled();
  });

  it("uses the exact private archive before OCR and reuses a finished draft without a second read", async () => {
    const id = randomUUID(), draft = await scan(id, path(id), "admin", false, db);
    expect(draft.status).toBe("review"); expect(draft.invoice.totalCents).toBe(4000); expect(draft.sha256).toBe(sha256); expect(draft.receiptUrl).toBe(`nac-invoice:${id}`);
    expect(mocks.file).toHaveBeenCalledWith(`accounting-invoices/${id}.jpg`, { generation: "9" }); expect(source.download).not.toHaveBeenCalled(); expect(mocks.url).not.toHaveBeenCalled();
    expect(mocks.read).toHaveBeenCalledWith(bytes, "image/jpeg"); await scan(id, path(id), "admin", false, db); expect(mocks.read).toHaveBeenCalledTimes(1);
  });
  it("keeps the original when OCR fails and retries from the immutable copy", async () => {
    const id = randomUUID(); mocks.read.mockRejectedValueOnce(new Error("No se encontró texto legible."));
    const failed = await scan(id, path(id), "admin", false, db); expect(failed.status).toBe("failed"); expect(failed.receiptUrl).toBe(`nac-invoice:${id}`);
    await scan(id, path(id), "admin", false, db); expect(mocks.read).toHaveBeenCalledTimes(1);
    source.download.mockResolvedValue([Buffer.from("a replaced upload")]);
    expect((await scan(id, path(id), "admin", true, db)).status).toBe("review"); expect(source.download).not.toHaveBeenCalled(); expect(snapshot.download).toHaveBeenCalledTimes(2);
  });
  it("shows service configuration failures and records the stage without invoice contents", async () => {
    const id = randomUUID();
    mocks.read.mockRejectedValueOnce(visionFailure({ code: 7, details: [{ reason: "SERVICE_DISABLED" }], message: `${text} https://example.com/?token=SECRET` }));
    const failed = await scan(id, path(id), "admin", false, db);
    expect(failed.status).toBe("failed"); expect(failed.error).toContain("habilitar Google Cloud Vision"); expect(failed.receiptUrl).toBe(`nac-invoice:${id}`);
    expect((await db.doc(`accountingInvoiceDrafts/${id}`).get()).data()?.error).toBe(failed.error);
    expect(console.warn).toHaveBeenCalledWith("[invoice-capture] failed", expect.objectContaining({ draftId: id, stage: "read_document", code: "service_disabled", providerStatus: 7, providerReason: "SERVICE_DISABLED", originalSaved: true }));
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toMatch(/Bakery Supply|40\.00|SECRET|example.com/);
    expect((await scan(id, path(id), "admin", true, db)).status).toBe("review"); expect(snapshot.download).toHaveBeenCalledTimes(2);
  });
  it("separates storage failures from unreadable photos and permits a retry", async () => {
    const id = randomUUID(); snapshot.download.mockRejectedValueOnce(Object.assign(new Error("https://example.com/?token=SECRET"), { code: 403 }));
    const failed = await scan(id, path(id), "admin", false, db);
    expect(failed.status).toBe("failed"); expect(failed.error).toContain("acceder al archivo"); expect(failed.error).not.toMatch(/SECRET|texto|enfocad/); expect(mocks.read).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith("[invoice-capture] failed", expect.objectContaining({ stage: "read_archive", providerStatus: 403, originalSaved: false }));
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("SECRET");
    expect((await scan(id, path(id), "admin", true, db)).status).toBe("review");
  });
  it("leases a single provider read for simultaneous retries", async () => {
    const id = randomUUID(); const drafts = await Promise.all([scan(id, path(id), "admin", false, db), scan(id, path(id), "admin", false, db)]);
    expect(drafts.some(d => d.status === "review")).toBe(true); expect(mocks.read).toHaveBeenCalledTimes(1); expect((await db.doc(`accountingInvoiceDrafts/${id}`).get()).data()?.status).toBe("review");
  });
  it("recognizes an already posted file without purchasing another OCR read", async () => {
    await db.doc(`accountingInvoiceKeys/${createHash("sha256").update(`file:${sha256}`).digest("hex")}`).set({ recordId: "existing-entry" });
    const id = randomUUID(), draft = await scan(id, path(id), "admin", false, db); expect(draft.duplicateId).toBe("existing-entry"); expect(draft.duplicateKind).toBe("file"); expect(mocks.read).not.toHaveBeenCalled();
  });
  it("requires a completed private-upload ticket before starting a new OCR draft", async () => {
    const id = randomUUID(), implementation = (await import("../invoiceCaptureServer")).scanPurchaseInvoice;
    await expect(implementation(id, path(id), "admin", false, db)).rejects.toMatchObject({ status: 403 });
    expect((await db.doc(`accountingInvoiceDrafts/${id}`).get()).exists).toBe(false); expect(mocks.read).not.toHaveBeenCalled();
  });
  it("denies a foreign initial capture before any draft write while keeping archived drafts shared by admins", async () => {
    const id = randomUUID(), implementation = (await import("../invoiceCaptureServer")).scanPurchaseInvoice;
    await db.doc(`accountingReceipts/${id}`).set({ id, kind: "invoice", status: "ready", createdBy: "owner-a", createdAt: Date.now(), expiresAt: Date.now() + 30000,
      sourcePath: path(id), contentType: "image/jpeg", sourceGeneration: "7", snapshotPath: `accounting-invoices/${id}.jpg`, generation: "9", sha256, size: bytes.length });
    await expect(implementation(id, path(id), "admin-b", false, db)).rejects.toMatchObject({ status: 403 });
    expect((await db.doc(`accountingInvoiceDrafts/${id}`).get()).exists).toBe(false); expect(mocks.read).not.toHaveBeenCalled();
    expect((await implementation(id, path(id), "owner-a", false, db)).status).toBe("review");
    expect((await implementation(id, path(id), "admin-b", true, db)).status).toBe("review");
    expect(mocks.read).toHaveBeenCalledTimes(2);
  });
  it("keeps historical token references unchanged when retrying their original archive", async () => {
    const id = randomUUID(), legacy = "https://firebasestorage.googleapis.com/v0/b/demo/o/original?alt=media&token=legacy";
    await db.doc(`accountingInvoiceDrafts/${id}`).set({ id, storagePath: path(id), receiptUrl: legacy, sha256, createdAt: Date.now(), status: "failed", invoice: (await import("../purchaseInvoice")).blankInvoice(), warnings: [] });
    const draft = await (await import("../invoiceCaptureServer")).scanPurchaseInvoice(id, path(id), "admin", true, db);
    expect(draft.status).toBe("review"); expect(draft.receiptUrl).toBe(legacy); expect(mocks.url).not.toHaveBeenCalled();
    expect((await db.doc(`accountingReceipts/${id}`).get()).exists).toBe(false);
  });
  it("rejects altered archived bytes before retrying OCR", async () => {
    const id = randomUUID(); mocks.read.mockRejectedValueOnce(new Error("No se pudo leer.")); await scan(id, path(id), "admin", false, db); snapshot.download.mockResolvedValue([Buffer.from("tampered")]);
    const d = await scan(id, path(id), "admin", true, db); expect(d.error).toContain("verificar el original"); expect(mocks.read).toHaveBeenCalledTimes(1);
  });
});

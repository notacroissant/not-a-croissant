import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const storage = vi.hoisted(() => ({ file: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => { if (!enabled) throw new Error("Emulator required"); return getFirestore(getApps().find((app) => app.name === "accounting-receipts") ?? initializeApp({ projectId: "demo-nac-receipts" }, "accounting-receipts")); },
  adminBucket: () => ({ file: storage.file }),
}));
type Stored = { bytes: Buffer; metadata: { contentType: string; size: string; generation: string; contentEncoding?: string; metadata: Record<string, string> } };
const objects = new Map<string, Stored>();
const jpeg = Buffer.from([255, 216, 255, 224, ...Buffer.from("synthetic fixture")]);
const missing = () => Object.assign(new Error("missing test generation"), { code: 404 });
let db: FirebaseFirestore.Firestore, api: typeof import("../accountingReceiptServer");
beforeAll(async () => {
  if (!enabled) return;
  db = (await import("../firebase/admin")).adminDb();
  api = await import("../accountingReceiptServer");
});
beforeEach(async () => {
  if (!enabled) return;
  for (const collection of await db.listCollections()) await db.recursiveDelete(collection);
  objects.clear(); storage.file.mockReset();
  storage.file.mockImplementation((path: string, options?: { generation?: string }) => {
    const read = () => {
      const object = objects.get(path);
      if (!object || (options?.generation && object.metadata.generation !== options.generation)) throw missing();
      return object;
    };
    return {
      getMetadata: vi.fn(async () => [read().metadata]),
      download: vi.fn(async (opts?: { end?: number }) => [Buffer.from(read().bytes).subarray(0, (opts?.end ?? Infinity) + 1)]),
      save: vi.fn(async (bytes: Buffer, opts: { preconditionOpts?: { ifGenerationMatch?: number }; metadata: { contentType: string; metadata: Record<string, string> } }) => {
        if (objects.has(path) && opts.preconditionOpts?.ifGenerationMatch === 0) throw Object.assign(new Error("already exists"), { code: 412 });
        objects.set(path, { bytes: Buffer.from(bytes), metadata: { ...opts.metadata, size: String(bytes.length), generation: "9" } });
      }),
      delete: vi.fn(async (opts: { ifGenerationMatch: string }) => {
        if (read().metadata.generation !== opts.ifGenerationMatch) throw Object.assign(new Error("changed generation"), { code: 412 });
        objects.delete(path);
      }),
    };
  });
});
const prepare = async (kind: "receipt" | "invoice" = "receipt", mime = "image/jpeg") => {
  const id = randomUUID(), ticket = await api.prepareAccountingReceipt(id, mime, kind, "admin", db);
  objects.set(ticket.storagePath, { bytes: jpeg, metadata: { generation: "7", size: String(jpeg.length), contentType: mime, metadata: { firebaseStorageDownloadTokens: "staging-only" } } });
  return ticket;
};
describe.skipIf(!enabled)("private accounting receipts", () => {
  it("archives the exact upload without a public token, deletes only staging, and replays durably", async () => {
    const ticket = await prepare();
    const result = await api.finalizeAccountingReceipt(ticket.id, "7", "admin", db);
    expect(result.receiptUrl).toBe(`nac-receipt:${ticket.id}`);
    expect(objects.has(ticket.storagePath)).toBe(false);
    const archive = objects.get(`accounting-receipts/${ticket.id}.jpg`)!;
    expect(archive.metadata.metadata).not.toHaveProperty("firebaseStorageDownloadTokens");
    expect(archive.bytes).toEqual(jpeg);
    expect(await api.finalizeAccountingReceipt(ticket.id, "7", "admin", db)).toEqual(result);
    expect((await api.readPrivateReceipt("receipt", ticket.id, db)).bytes).toEqual(jpeg);
    expect(storage.file).toHaveBeenCalledWith(ticket.storagePath, { generation: "7" });
    expect(storage.file).toHaveBeenCalledWith(`accounting-receipts/${ticket.id}.jpg`, { generation: "9" });
  });
  it("denies another actor, forged ids and arbitrary object paths", async () => {
    const ticket = await prepare();
    await expect(api.prepareAccountingReceipt(ticket.id, "image/jpeg", "receipt", "editor", db)).rejects.toMatchObject({ status: 403 });
    await expect(api.finalizeAccountingReceipt(ticket.id, "7", "editor", db)).rejects.toMatchObject({ status: 403 });
    await expect(api.finalizeAccountingReceipt("../../backups/secret", "7", "admin", db)).rejects.toMatchObject({ status: 400 });
    await expect(api.prepareAccountingReceipt(randomUUID(), "image/svg+xml", "receipt", "admin", db)).rejects.toMatchObject({ status: 400 });
    const malformedId = randomUUID();
    await expect(api.prepareAccountingReceipt(malformedId, "image/jpeg", ["receipt"], "admin", db)).rejects.toMatchObject({ status: 400 });
    expect((await db.doc(`accountingReceipts/${malformedId}`).get()).exists).toBe(false);
    await expect(api.readPrivateReceipt("receipt", "../secret", db)).rejects.toMatchObject({ status: 404 });
    expect(objects.size).toBe(1);
  });
  it("binds one source generation and never silently adopts a replacement", async () => {
    const ticket = await prepare();
    objects.get(ticket.storagePath)!.metadata.generation = "8";
    await expect(api.finalizeAccountingReceipt(ticket.id, "7", "admin", db)).rejects.toBeTruthy();
    await expect(api.finalizeAccountingReceipt(ticket.id, "8", "admin", db)).rejects.toMatchObject({ status: 409 });
    expect(objects.has(`accounting-receipts/${ticket.id}.jpg`)).toBe(false);
  });
  it("requires matching bytes, MIME, length and uncompressed metadata", async () => {
    const wrong = await prepare("receipt", "image/png");
    await expect(api.finalizeAccountingReceipt(wrong.id, "7", "admin", db)).rejects.toMatchObject({ status: 400 });
    const large = await prepare(); objects.get(large.storagePath)!.metadata.size = String(10 * 1024 * 1024);
    await expect(api.finalizeAccountingReceipt(large.id, "7", "admin", db)).rejects.toMatchObject({ status: 400 });
    const compressed = await prepare(); objects.get(compressed.storagePath)!.metadata.contentEncoding = "gzip";
    await expect(api.finalizeAccountingReceipt(compressed.id, "7", "admin", db)).rejects.toMatchObject({ status: 400 });
    const truncated = await prepare(); objects.get(truncated.storagePath)!.metadata.size = String(jpeg.length + 1);
    await expect(api.finalizeAccountingReceipt(truncated.id, "7", "admin", db)).rejects.toMatchObject({ status: 400 });
    expect([...objects.keys()].some((key) => key.startsWith("accounting-receipts/"))).toBe(false);
  });
  it("handles simultaneous identical finalization with a single immutable snapshot", async () => {
    const ticket = await prepare();
    const results = await Promise.all([api.finalizeAccountingReceipt(ticket.id, "7", "admin", db), api.finalizeAccountingReceipt(ticket.id, "7", "admin", db)]);
    expect(results[0]).toEqual(results[1]);
    expect([...objects.keys()]).toEqual([`accounting-receipts/${ticket.id}.jpg`]);
    await expect(api.finalizeAccountingReceipt(ticket.id, "8", "admin", db)).rejects.toMatchObject({ status: 409 });
  });
  it("refuses changed archive bytes and namespace substitution on download", async () => {
    const ticket = await prepare(); await api.finalizeAccountingReceipt(ticket.id, "7", "admin", db);
    objects.get(`accounting-receipts/${ticket.id}.jpg`)!.bytes = Buffer.from([255, 216, 255, 0]);
    await expect(api.readPrivateReceipt("receipt", ticket.id, db)).rejects.toMatchObject({ status: 409 });
    await db.doc(`accountingReceipts/${ticket.id}`).update({ snapshotPath: "backups/private.json" });
    await expect(api.readPrivateReceipt("receipt", ticket.id, db)).rejects.toMatchObject({ status: 404 });
  });
  it("expires incomplete tickets and gives invoices their own private reference and archive", async () => {
    const expired = await prepare(); await db.doc(`accountingReceipts/${expired.id}`).update({ expiresAt: 1 });
    await expect(api.finalizeAccountingReceipt(expired.id, "7", "admin", db)).rejects.toMatchObject({ status: 409 });
    const invoice = await prepare("invoice");
    expect(invoice.storagePath).toBe(`expense-receipts/invoice-${invoice.id}.jpg`);
    expect((await api.finalizeAccountingReceipt(invoice.id, "7", "admin", db)).receiptUrl).toBe(`nac-invoice:${invoice.id}`);
    expect((await api.readyInvoiceReceipt(invoice.id, invoice.storagePath, "admin", db)).snapshotPath).toBe(`accounting-invoices/${invoice.id}.jpg`);
    await expect(api.readyInvoiceReceipt(invoice.id, invoice.storagePath, "other-admin", db)).rejects.toMatchObject({ status: 403 });
  });
});

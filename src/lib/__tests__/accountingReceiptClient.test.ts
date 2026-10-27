// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const storage = vi.hoisted(() => ({ upload: vi.fn(), compress: vi.fn() }));
vi.mock("firebase/storage", () => ({ ref: (_storage: unknown, path: string) => path, uploadBytes: storage.upload }));
vi.mock("@/lib/firebase/client", () => ({ storage: {} }));
vi.mock("@/lib/imageCompress", () => ({ compressImage: storage.compress, DOC_OPTS: {} }));
import { uploadAccountingReceipt } from "../accountingReceiptClient";
const id = "550e8400-e29b-41d4-a716-446655440000", path = `expense-receipts/receipt-${id}.jpg`;
const file = new File([new Uint8Array([255, 216, 255, 224])], "photo.jpg", { type: "image/jpeg" });
beforeEach(() => {
  storage.upload.mockReset().mockResolvedValue({ metadata: { generation: "7" } });
  storage.compress.mockReset().mockResolvedValue(file);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id, storagePath: path })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ receiptUrl: `nac-receipt:${id}`, storagePath: path }))));
});
afterEach(() => vi.unstubAllGlobals());
it("uses authenticated prepare/finalize and the exact generation returned by upload, without obtaining a download URL", async () => {
  expect(await uploadAccountingReceipt(file, "token", "receipt", id)).toEqual({ id, storagePath: path, receiptUrl: `nac-receipt:${id}` });
  expect(storage.upload).toHaveBeenCalledWith(path, file, { contentType: "image/jpeg" });
  const calls = vi.mocked(fetch).mock.calls;
  expect(JSON.parse(String(calls[1][1]?.body))).toEqual({ action: "finalize", id, generation: "7" });
  for (const [, init] of calls) expect(init).toMatchObject({ cache: "no-store", headers: { Authorization: "Bearer token" } });
});
it("refuses unexpected upload paths and a private reference bound to another id", async () => {
  vi.mocked(fetch).mockReset().mockResolvedValueOnce(new Response(JSON.stringify({ id, storagePath: "expense-receipts/../../backups/secret.jpg" })));
  await expect(uploadAccountingReceipt(file, "token", "receipt", id)).rejects.toThrow("preparar");
  expect(storage.upload).not.toHaveBeenCalled();
  vi.mocked(fetch).mockReset().mockResolvedValueOnce(new Response(JSON.stringify({ id, storagePath: path })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ receiptUrl: "nac-receipt:550e8400-e29b-41d4-a716-446655440001", storagePath: path })));
  await expect(uploadAccountingReceipt(file, "token", "receipt", id)).rejects.toThrow("verificar");
});
it("does not upload unsupported/empty files or unauthenticated requests", async () => {
  await expect(uploadAccountingReceipt(file, "", "receipt", id)).rejects.toThrow("sesión");
  storage.compress.mockResolvedValueOnce(new File(["<svg/>"], "image.svg", { type: "image/svg+xml" }));
  await expect(uploadAccountingReceipt(file, "token", "receipt", id)).rejects.toThrow("JPG");
  storage.compress.mockResolvedValueOnce(new File([], "image.jpg", { type: "image/jpeg" }));
  await expect(uploadAccountingReceipt(file, "token", "receipt", id)).rejects.toThrow("JPG");
  expect(fetch).not.toHaveBeenCalled(); expect(storage.upload).not.toHaveBeenCalled();
});

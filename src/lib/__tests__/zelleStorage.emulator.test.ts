import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectStorageEmulator, deleteObject, getBytes, getStorage, ref, uploadBytes, type FirebaseStorage } from "firebase/storage";
import { zelleReceiptPath } from "../zelleReceiptPath";

const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
const enabled = !!emulator;
const apps: FirebaseApp[] = [];
let owner: FirebaseStorage;
let other: FirebaseStorage;
const bytes = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
const meta = { contentType: "image/jpeg" };

function storageFor(uid: string) {
  if (!emulator) throw new Error("Storage emulator required");
  const [host, port] = emulator.split(":");
  if (host !== "127.0.0.1" && host !== "localhost") throw new Error("Only a local Storage emulator is permitted");
  const app = initializeApp({ projectId: "demo-nac-storage", storageBucket: "demo-nac-storage.appspot.com", apiKey: "test-only" }, `receipt-storage-${uid}`);
  apps.push(app);
  const storage = getStorage(app);
  connectStorageEmulator(storage, host, Number(port), { mockUserToken: { sub: uid, user_id: uid, email: `${uid}@example.test` } });
  return storage;
}

beforeAll(() => {
  if (!enabled) return;
  owner = storageFor("customer1");
  other = storageFor("customer2");
});
afterAll(async () => { await Promise.all(apps.map(app => deleteApp(app))); });

describe.skipIf(!enabled)("immutable Zelle receipt Storage rules", () => {
  it("accepts the versioned folder with the existing filename and uid contract", async () => {
    const first = zelleReceiptPath("customer1", "compatible-order", "jpg");
    const second = zelleReceiptPath("customer1", "compatible-order", "png");
    await uploadBytes(ref(owner, first), bytes, meta);
    await uploadBytes(ref(owner, second), bytes, { contentType: "image/png" });
    expect(first).not.toBe(second);
  });

  it("permits a new version, but never an overwrite or deletion of that version", async () => {
    const path = zelleReceiptPath("customer1", "order1", "jpg");
    await uploadBytes(ref(owner, path), bytes, meta);
    await expect(uploadBytes(ref(owner, path), new Uint8Array([9, 9, 9]), meta)).rejects.toMatchObject({ code: "storage/unauthorized" });
    await expect(deleteObject(ref(owner, path))).rejects.toMatchObject({ code: "storage/unauthorized" });
    expect(new Uint8Array(await getBytes(ref(owner, path)))).toEqual(bytes);
    const replacement = zelleReceiptPath("customer1", "order1", "jpg");
    await expect(uploadBytes(ref(owner, replacement), bytes, meta)).resolves.toBeTruthy();
    expect(new Uint8Array(await getBytes(ref(owner, path)))).toEqual(bytes);
  });

  it("protects historical fixed objects while preserving their read access", async () => {
    const path = "zelle-proofs/customer1/legacy/comprobante.jpg";
    await uploadBytes(ref(owner, path), bytes, meta);
    await expect(uploadBytes(ref(owner, path), new Uint8Array([9]), meta)).rejects.toMatchObject({ code: "storage/unauthorized" });
    expect(new Uint8Array(await getBytes(ref(owner, path)))).toEqual(bytes);
  });

  it("does not give another customer read or upload access", async () => {
    const path = zelleReceiptPath("customer1", "private-order", "jpg");
    await uploadBytes(ref(owner, path), bytes, meta);
    await expect(getBytes(ref(other, path))).rejects.toMatchObject({ code: "storage/unauthorized" });
    await expect(uploadBytes(ref(other, zelleReceiptPath("customer1", "other-order", "jpg")), bytes, meta)).rejects.toMatchObject({ code: "storage/unauthorized" });
  });

  it("keeps the existing content type and size limits", async () => {
    await expect(uploadBytes(ref(owner, zelleReceiptPath("customer1", "text", "jpg")), bytes, { contentType: "text/plain" })).rejects.toMatchObject({ code: "storage/unauthorized" });
    await expect(uploadBytes(ref(owner, zelleReceiptPath("customer1", "large", "jpg")), new Uint8Array(5 * 1024 * 1024), meta)).rejects.toMatchObject({ code: "storage/unauthorized" });
  });
});

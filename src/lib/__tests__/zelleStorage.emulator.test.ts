import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectStorageEmulator, deleteObject, getBytes, getStorage, ref, uploadBytes, type FirebaseStorage } from "firebase/storage";
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp, type App } from "firebase-admin/app";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import { zelleGrantedReceiptPath, zelleReceiptPath } from "../zelleReceiptPath";

const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST || "";
const enabled = /^(127\.0\.0\.1|localhost):\d+$/.test(emulator) &&
  /^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "");
const apps: FirebaseApp[] = [];
let adminApp: App, adminDb: Firestore, owner: FirebaseStorage, other: FirebaseStorage;
const bytes = new Uint8Array(256).fill(3), meta = { contentType: "image/jpeg" };
bytes.set([0xff, 0xd8, 0xff]);

function storageFor(uid: string) {
  const [host, port] = emulator.split(":");
  const app = initializeApp({ projectId: "demo-nac-storage", storageBucket: "demo-nac-storage.appspot.com", apiKey: "test-only" }, `receipt-storage-${uid}`);
  apps.push(app);
  const storage = getStorage(app);
  connectStorageEmulator(storage, host, Number(port), { mockUserToken: { sub: uid, user_id: uid, email: `${uid}@example.test` } });
  return storage;
}
async function grant(uid: string, orderId: string, ext = "jpg", expiresAt = Date.now() + 60_000) {
  const id = randomUUID();
  await adminDb.doc(`zelleUploadGrants/${id}`).set({
    uid, orderId, fileName: `comprobante.${ext}`, expiresAt: Timestamp.fromMillis(expiresAt),
  });
  return zelleGrantedReceiptPath(uid, orderId, id, ext);
}

beforeAll(async () => {
  if (!enabled) return;
  adminApp = initializeAdminApp({ projectId: "demo-nac-storage" }, "zelle-storage-test-admin");
  adminDb = getFirestore(adminApp);
  owner = storageFor("customer1");
  other = storageFor("customer2");
}, 20_000);
afterAll(async () => {
  await Promise.all(apps.map(app => deleteApp(app)));
  if (adminDb) await adminDb.terminate();
  if (adminApp) await deleteAdminApp(adminApp);
});

describe.skipIf(!enabled)("one-time Zelle upload grants", () => {
  it("allows a signed-in uploader one granted image, without replacement or deletion", async () => {
    const path = await grant("customer1", "order-one");
    await uploadBytes(ref(owner, path), bytes, meta);
    await expect(uploadBytes(ref(owner, path), bytes, meta)).rejects.toMatchObject({ code: "storage/unauthorized" });
    await expect(deleteObject(ref(owner, path))).rejects.toMatchObject({ code: "storage/unauthorized" });
    expect(new Uint8Array(await getBytes(ref(owner, path)))).toEqual(bytes);
  });

  it("rejects any upload with no server grant, including the old path", async () => {
    await expect(uploadBytes(ref(owner, zelleReceiptPath("customer1", "legacy", "jpg")), bytes, meta))
      .rejects.toMatchObject({ code: "storage/unauthorized" });
    const path = zelleGrantedReceiptPath("customer1", "order-one", randomUUID(), "jpg");
    await expect(uploadBytes(ref(owner, path), bytes, meta)).rejects.toMatchObject({ code: "storage/unauthorized" });
  });

  it("does not let another customer use or read the uploader's grant", async () => {
    const path = await grant("customer1", "private-order");
    await expect(uploadBytes(ref(other, path), bytes, meta)).rejects.toMatchObject({ code: "storage/unauthorized" });
    await uploadBytes(ref(owner, path), bytes, meta);
    await expect(getBytes(ref(other, path))).rejects.toMatchObject({ code: "storage/unauthorized" });
  });

  it("enforces short-lived grants, file binding, mime type and maximum size", async () => {
    const expired = await grant("customer1", "expired", "jpg", Date.now() - 1_000);
    await expect(uploadBytes(ref(owner, expired), bytes, meta)).rejects.toMatchObject({ code: "storage/unauthorized" });
    const path = await grant("customer1", "valid");
    await expect(uploadBytes(ref(owner, path.replace("comprobante.jpg", "comprobante.png")), bytes, { contentType: "image/png" }))
      .rejects.toMatchObject({ code: "storage/unauthorized" });
    await expect(uploadBytes(ref(owner, path), bytes, { contentType: "text/plain" }))
      .rejects.toMatchObject({ code: "storage/unauthorized" });
    await expect(uploadBytes(ref(owner, path), new Uint8Array(5 * 1024 * 1024), meta))
      .rejects.toMatchObject({ code: "storage/unauthorized" });
  });
});

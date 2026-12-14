import { readFile } from "node:fs/promises";
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp, type App } from "firebase-admin/app";
import { getFirestore as getAdminFirestore, type Firestore as AdminFirestore } from "firebase-admin/firestore";
import { initializeApp, deleteApp, type FirebaseApp } from "firebase/app";
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore, setDoc, setLogLevel, terminate, type Firestore } from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const emulator = process.env.FIRESTORE_EMULATOR_HOST || "";
const enabled = /^(127\.0\.0\.1|localhost):\d+$/.test(emulator);
const project = "demo-nac-driver-security";
const clients = new Map<string, Firestore>(), apps: FirebaseApp[] = [];
let adminApp: App, admin: AdminFirestore;

function clientFor(role: string) {
  const [host, port] = emulator.split(":");
  const app = initializeApp({ projectId: project, apiKey: "test-only" }, `driver-security-${role}`);
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, Number(port), role === "anonymous" ? undefined
    : { mockUserToken: { sub: role, user_id: role, email: `${role}@example.test` } });
  clients.set(role, db);
  return db;
}
const location = (owner: string, orderId = "active") => ({
  orderId, driverUid: owner, lat: 40.7, lng: -73.9, updatedAt: 1_800_000_000_000, active: true,
});

beforeAll(async () => {
  if (!enabled) return;
  setLogLevel("silent");
  const rules = await readFile(new URL("../../../firestore.rules", import.meta.url), "utf8");
  const loaded = await fetch(`http://${emulator}/emulator/v1/projects/${project}:securityRules`, {
    method: "PUT", headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content: rules }] } }),
  });
  if (!loaded.ok) throw new Error(`Could not load security rules (${loaded.status})`);
  adminApp = initializeAdminApp({ projectId: project }, "driver-security-seed");
  admin = getAdminFirestore(adminApp);
  for (const existing of await admin.listCollections()) await admin.recursiveDelete(existing);
  const batch = admin.batch();
  for (const [uid, role] of [["driver", "driver"], ["otherDriver", "driver"], ["customer", "customer"], ["admin", "admin"]]) {
    batch.set(admin.doc(`users/${uid}`), { role });
  }
  for (const [id, fulfillment, status, cancelledAt] of [
    ["active", "delivery", 3, null], ["ready", "delivery", 2, null],
    ["pickup", "pickup", 3, null], ["cancelled", "delivery", 3, 1_800_000_000_000],
  ] as const) {
    batch.set(admin.doc(`orders/${id}`), { userId: "customer", fulfillment, status, cancelledAt, assignedDriverUid: "driver" });
  }
  await batch.commit();
  for (const role of ["anonymous", "customer", "driver", "otherDriver", "admin"]) clientFor(role);
}, 20_000);

afterAll(async () => {
  await Promise.all([...clients.values()].map(db => terminate(db)));
  await Promise.all(apps.map(app => deleteApp(app)));
  if (admin) await admin.terminate();
  if (adminApp) await deleteAdminApp(adminApp);
});

describe.skipIf(!enabled)("driver GPS security rules", () => {
  it("allows only valid live delivery tracking from a driver", async () => {
    const driver = clients.get("driver")!;
    await setDoc(doc(driver, "driverLocations/active"), location("driver"));
    for (const orderId of ["ready", "pickup", "cancelled", "unknown"]) {
      await expect(setDoc(doc(driver, "driverLocations", orderId), location("driver", orderId)))
        .rejects.toMatchObject({ code: "permission-denied" });
    }
    await expect(setDoc(doc(driver, "driverLocations/active"), { ...location("driver"), lat: 900 }))
      .rejects.toMatchObject({ code: "permission-denied" });
  });

  it("prevents other drivers from overwriting a live location", async () => {
    await expect(setDoc(doc(clients.get("otherDriver")!, "driverLocations/active"), location("otherDriver")))
      .rejects.toMatchObject({ code: "permission-denied" });
  });

  it("keeps GPS private and lets its driver deactivate tracking", async () => {
    const customer = clients.get("customer")!, driver = clients.get("driver")!;
    expect((await getDocFromServer(doc(customer, "driverLocations/active"))).data()?.driverUid).toBe("driver");
    await expect(getDocFromServer(doc(clients.get("anonymous")!, "driverLocations/active")))
      .rejects.toMatchObject({ code: "permission-denied" });
    await expect(setDoc(doc(customer, "driverLocations/active"), { active: false }, { merge: true }))
      .rejects.toMatchObject({ code: "permission-denied" });
    await setDoc(doc(driver, "driverLocations/active"), { active: false }, { merge: true });
  });
});

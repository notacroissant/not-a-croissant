import { readFile } from "node:fs/promises";
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp, type App } from "firebase-admin/app";
import { getFirestore as getAdminFirestore, type Firestore as AdminFirestore } from "firebase-admin/firestore";
import { initializeApp, deleteApp, type FirebaseApp } from "firebase/app";
import { collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, getFirestore, setDoc, setLogLevel, terminate, type Firestore } from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const emulator = process.env.FIRESTORE_EMULATOR_HOST || "";
const enabled = /^(127\.0\.0\.1|localhost):\d+$/.test(emulator);
const project = "demo-nac-email-rules";
const clients = new Map<string, Firestore>(), apps: FirebaseApp[] = [];
let adminApp: App, admin: AdminFirestore;
const privatePaths = [
  "subscribers/private", "subscribers/private/consents/proof", "newsletterConfirmations/private",
  "newsletterUnsubscribeEvents/private", "newsletterLifecycle/private", "emailCampaigns/private", "emailCampaigns/private/recipients/private",
  "emailDeliveries/private", "emailProviderEvents/private", "emailSystem/status", "emailSystem/worker",
  "weeklySummaryDispatches/private", "cartReminders/private", "commercialLimits/private",
];

function clientFor(role: string) {
  const [host, rawPort] = emulator.split(":");
  const app = initializeApp({ projectId: project, apiKey: "test-only" }, `email-rules-${role}`);
  apps.push(app);
  const client = getFirestore(app);
  connectFirestoreEmulator(client, host, Number(rawPort), role === "anonymous" ? undefined
    : { mockUserToken: { sub: role, user_id: role, email: `${role}@example.test` } });
  clients.set(role, client);
  return client;
}

beforeAll(async () => {
  if (!enabled) return;
  setLogLevel("silent");
  // Upload this checkout's actual rules to a separate local demo project. No
  // production credentials, Firebase CLI deployment, or non-local URL is used.
  const rules = await readFile(new URL("../../../firestore.rules", import.meta.url), "utf8");
  const loaded = await fetch(`http://${emulator}/emulator/v1/projects/${project}:securityRules`, {
    method: "PUT", headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content: rules }] } }),
  });
  if (!loaded.ok) throw new Error(`Could not load local security rules (${loaded.status})`);
  adminApp = initializeAdminApp({ projectId: project }, "email-rules-seed");
  admin = getAdminFirestore(adminApp);
  for (const existing of await admin.listCollections()) await admin.recursiveDelete(existing);
  const batch = admin.batch();
  for (const role of ["admin", "customer", "editor"]) batch.set(admin.doc(`users/${role}`), { role, email: `${role}@example.test` });
  batch.set(admin.doc("config/store"), { open: true, internalCapacity: 40 });
  batch.set(admin.doc("products/one"), { priceCents: 2000, wholesalePriceCents: 1400 });
  batch.set(admin.doc("config/emails"), { avisosInternos: ["internal@example.test"], apagados: [] });
  for (const path of privatePaths) batch.set(admin.doc(path), { private: true });
  await batch.commit();
  for (const role of ["anonymous", "admin", "customer", "editor"]) clientFor(role);
}, 20_000);

afterAll(async () => {
  await Promise.all([...clients.values()].map(client => terminate(client)));
  await Promise.all(apps.map(app => deleteApp(app)));
  if (admin) await admin.terminate();
  if (adminApp) await deleteAdminApp(adminApp);
});

describe.skipIf(!enabled)("real Firestore rules for private mail data", () => {
  it("limits raw store settings to staff and mail settings to admins", async () => {
    for (const [role, client] of clients) {
      const store = getDocFromServer(doc(client, "config/store"));
      if (role === "admin" || role === "editor") {
        expect((await store).data()).toEqual({ open: true, internalCapacity: 40 });
      } else await expect(store).rejects.toMatchObject({ code: "permission-denied" });
      const internal = getDocFromServer(doc(client, "config/emails"));
      if (role === "admin") expect((await internal).data()?.avisosInternos).toEqual(["internal@example.test"]);
      else await expect(internal).rejects.toMatchObject({ code: "permission-denied" });
    }
  }, 15_000);
  it("denies public and customer access to wholesale pricing documents", async () => {
    for (const [role, client] of clients) {
      const product = getDocFromServer(doc(client, "products/one"));
      if (role === "admin" || role === "editor") {
        expect((await product).data()?.wholesalePriceCents).toBe(1400);
      } else await expect(product).rejects.toMatchObject({ code: "permission-denied" });
    }
  }, 15_000);
  it("denies client mail-configuration writes even for an administrator", async () => {
    await Promise.all([...clients.values()].map(client => expect(setDoc(doc(client, "config/emails"), { avisosInternos: ["changed@example.test"] }))
      .rejects.toMatchObject({ code: "permission-denied" })));
  });
  it.each(["anonymous", "customer", "editor", "admin"])("keeps recipients, action tokens and stored bodies server-only for %s", async role => {
    const client = clients.get(role)!;
    await Promise.all(privatePaths.map(path => expect(getDocFromServer(doc(client, path))).rejects.toMatchObject({ code: "permission-denied" })));
    await Promise.all(privatePaths.map(path => expect(setDoc(doc(client, path), { status: "active" })).rejects.toMatchObject({ code: "permission-denied" })));
    await expect(getDocsFromServer(collection(client, "subscribers"))).rejects.toMatchObject({ code: "permission-denied" });
    await expect(getDocsFromServer(collection(client, "emailCampaigns"))).rejects.toMatchObject({ code: "permission-denied" });
  }, 15_000);
});

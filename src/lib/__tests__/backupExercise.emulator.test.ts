import { createHash, randomUUID } from "node:crypto";
import { Firestore, Timestamp } from "firebase-admin/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  EXPECTED_PROJECT, EXPECTED_BUCKET, LEASE_MS, acquireExercise, createAndVerifyCopy,
  finalizeExercise, failExercise, verifiedRestore,
} from "../../../scripts/backup-exercise.mjs";
import { makeBackup, restoreBackupInEmulator } from "../backupCore";
import { emulatorDb } from "./emulatorDb";

const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const request = { version: 1, requestId: "synthetic-backup-check", projectId: EXPECTED_PROJECT, bucket: EXPECTED_BUCKET };
let db: FirebaseFirestore.Firestore;
let bucket: ReturnType<typeof fakeBucket>;

/** Storage double models create-only objects and generation-specific downloads. */
function fakeBucket() {
  type Stored = { raw: string; metadata: { generation: string; size: string; metadata: Record<string, string> } };
  const objects = new Map<string, Stored>();
  let saves = 0, downloads = 0, corruptDownload = false, changedMetadata = false;
  const api = {
    objects,
    get saves() { return saves; },
    get downloads() { return downloads; },
    corrupt() { corruptDownload = true; },
    changeMetadata() { changedMetadata = true; },
    file(path: string, options?: { generation?: string }) {
      return {
        async getMetadata() {
          const stored = objects.get(path);
          if (!stored) throw Object.assign(new Error("synthetic missing object"), { code: 404 });
          const metadata = structuredClone(stored.metadata);
          if (changedMetadata) metadata.metadata.backupSha256 = "f".repeat(64);
          return [metadata];
        },
        async save(raw: string, config: { preconditionOpts?: { ifGenerationMatch?: number }; metadata: { metadata: Record<string, string> } }) {
          expect(config.preconditionOpts?.ifGenerationMatch).toBe(0);
          if (objects.has(path)) throw Object.assign(new Error("synthetic existing object"), { code: 412 });
          saves++;
          objects.set(path, { raw, metadata: { generation: String(saves), size: String(Buffer.byteLength(raw)), metadata: config.metadata.metadata } });
        },
        async download() {
          const stored = objects.get(path);
          expect(options?.generation).toBe(stored?.metadata.generation);
          downloads++;
          return [Buffer.from(corruptDownload ? stored!.raw.replace("SYNTHETIC-PRIVATE-TEXT", "SYNTHETIC-CHANGED-TEXT") : stored!.raw)];
        },
      };
    },
  };
  return api;
}

beforeAll(() => { if (enabled) db = emulatorDb("backup-exercise"); });
beforeEach(async () => {
  if (!enabled) return;
  for (const collection of await db.listCollections()) await db.recursiveDelete(collection);
  bucket = fakeBucket();
  await db.doc("synthetic/example").set({ label: "SYNTHETIC-PRIVATE-TEXT", amount: 7, when: new Timestamp(1700000000, 500) });
  await db.doc("missing/parent/children/example").set({ label: "SYNTHETIC-NESTED-TEXT" });
});
afterAll(async () => { if (enabled) await db.terminate(); });

describe.skipIf(!enabled)("backup exercise state, stored integrity and local restoration", () => {
  async function exported() {
    const acquired = await acquireExercise(db, request);
    if (acquired.completed || !acquired.lease) throw new Error("synthetic lease expected");
    const result = await createAndVerifyCopy(db, bucket, request, acquired.lease);
    return { ...result, lease: acquired.lease };
  }

  it("creates one private object, reads its generation and commits health only after an exact restore", async () => {
    const { context, raw } = await exported();
    expect(bucket.saves).toBe(1); expect(bucket.downloads).toBe(1);
    expect((await db.doc("systemHealth/backup").get()).data()).toMatchObject({ state: "running" });
    const restored = await restoreBackupInEmulator(`demo-backup-restore-${randomUUID().slice(0, 8)}`, raw);
    const proof = verifiedRestore(context, restored, request);
    const receipt = await finalizeExercise(db, request, context, proof);
    expect(receipt).toMatchObject({ restorePassed: true, documentCount: 2, sha256: context.sha256 });
    expect(JSON.stringify(receipt)).not.toContain("SYNTHETIC-PRIVATE-TEXT");
    expect((await db.doc("systemHealth/backup").get()).data()).toMatchObject({
      state: "ok", leaseUntil: 0, documentCount: 2,
      lastRestoreVerifiedAt: proof.restoreVerifiedAt,
      restoredBackup: { createdAt: context.backupCreatedAt, sha256: context.sha256, documentCount: 2 },
    });
    expect((await makeBackup(db)).sha256).toBe(context.sha256);
    const replay = await acquireExercise(db, request);
    expect(replay).toMatchObject({ completed: true, receipt });
    expect(bucket.saves).toBe(1);
  }, 20_000);

  it("shares the daily backup lease and does not replace an active run", async () => {
    await db.doc("systemHealth/backup").set({ runId: "daily-active", state: "running", leaseUntil: Date.now() + 300_000 });
    await expect(acquireExercise(db, request)).rejects.toThrow("lease-busy");
    expect((await db.doc("systemHealth/backup").get()).data()?.runId).toBe("daily-active");
    expect(bucket.saves).toBe(0);
  });

  it("retries a failed restore using the same immutable backup, even if the live source changes", async () => {
    const first = await exported();
    await failExercise(db, request, first.lease, "restore-not-verified");
    await db.doc("synthetic/example").update({ amount: 99 });
    const second = await exported();
    expect(second.context.runId).not.toBe(first.context.runId);
    expect(second.context.sha256).toBe(first.context.sha256);
    expect(second.context.objectGeneration).toBe(first.context.objectGeneration);
    expect(second.raw).toBe(first.raw);
    expect(bucket.saves).toBe(1); expect(bucket.downloads).toBe(2);
  });

  it.each([false, true])("does not make an old retried copy fresh or replace a newer daily copy (newer=%s)", async (hasNewer) => {
    const old = Date.now() - 3 * 86_400_000;
    const newer = old + 86_400_000;
    const file = { ...await makeBackup(db), createdAt: old };
    const raw = JSON.stringify(file);
    const path = `backups/backup-${new Date(old).toISOString().slice(0, 10)}-verification-${request.requestId}.json`;
    bucket.objects.set(path, { raw, metadata: { generation: "1", size: String(Buffer.byteLength(raw)), metadata: {
      backupRequestId: request.requestId, backupSha256: file.sha256,
      objectSha256: createHash("sha256").update(raw).digest("hex"), documentCount: "2", backupCreatedAt: String(old),
    } } });
    await db.doc("systemHealth/backupVerification/requests/synthetic-backup-check").set({
      state: "error", projectId: request.projectId, bucket: request.bucket, objectPath: path,
    });
    await db.doc("systemHealth/backup").set({ state: "ok", leaseUntil: 0,
      backupCreatedAt: hasNewer ? newer : old, lastSuccessAt: hasNewer ? newer : old,
      lastVerifiedAt: hasNewer ? newer : old,
      path: hasNewer ? "backups/daily-newer.json" : path,
      sha256: hasNewer ? "f".repeat(64) : file.sha256, documentCount: hasNewer ? 9 : 2,
    });
    const { context } = await exported();
    expect(context.backupCreatedAt).toBe(old);
    const proof = verifiedRestore(context, { restored: 2, sha256: file.sha256 }, request);
    await finalizeExercise(db, request, context, proof);
    const health = (await db.doc("systemHealth/backup").get()).data()!;
    expect(health.lastSuccessAt).toBe(hasNewer ? newer : old);
    expect(health.backupCreatedAt).toBe(hasNewer ? newer : old);
    expect(Date.now() - health.backupCreatedAt).toBeGreaterThan(36 * 3_600_000);
    expect(health.path).toBe(hasNewer ? "backups/daily-newer.json" : path);
    expect(health.sha256).toBe(hasNewer ? "f".repeat(64) : file.sha256);
    expect(health.documentCount).toBe(hasNewer ? 9 : 2);
    if (hasNewer) expect(health.lastVerifiedAt).toBe(newer);
    expect(health.lastRestoreVerifiedAt).toBe(proof.restoreVerifiedAt);
    expect(health.restoredBackup.createdAt).toBe(old);
    expect(bucket.saves).toBe(0);
  });

  it.each(["bytes", "metadata"])("does not finalize when saved %s were changed", async (kind) => {
    const acquired = await acquireExercise(db, request);
    if (!acquired.lease) throw new Error("synthetic lease expected");
    if (kind === "bytes") bucket.corrupt(); else bucket.changeMetadata();
    await expect(createAndVerifyCopy(db, bucket, request, acquired.lease)).rejects.toThrow();
    expect((await db.doc("systemHealth/backupVerification/requests/synthetic-backup-check").get()).data()?.state).toBe("running");
    expect((await db.doc("systemHealth/backup").get()).data()?.lastSuccessAt).toBeUndefined();
  });

  it("rejects an empty export before creating any object", async () => {
    for (const collection of await db.listCollections()) await db.recursiveDelete(collection);
    const acquired = await acquireExercise(db, request);
    await expect(createAndVerifyCopy(db, bucket, request, acquired.lease!)).rejects.toThrow("empty-export");
    expect(bucket.saves).toBe(0);
  });

  it("rejects a nonempty local destination without overwriting its documents", async () => {
    const { raw } = await exported();
    const target = `demo-backup-nonempty-${randomUUID().slice(0, 8)}`;
    const targetDb = new Firestore({ projectId: target });
    try {
      await targetDb.doc("existing/record").set({ keep: true });
      await expect(restoreBackupInEmulator(target, raw)).rejects.toThrow(/vacío/);
      expect((await targetDb.doc("existing/record").get()).data()).toEqual({ keep: true });
      expect((await targetDb.collection("synthetic").get()).size).toBe(0);
    } finally { await targetDb.terminate(); }
  });

  it.each(["count", "sha", "file", "request"])("rejects a restore proof with a different %s", async (kind) => {
    const { context } = await exported();
    const proof = verifiedRestore(context, { restored: context.documentCount, sha256: context.sha256 }, request);
    if (kind === "count") proof.restored++;
    if (kind === "sha") proof.sha256 = "f".repeat(64);
    if (kind === "file") proof.objectSha256 = "f".repeat(64);
    if (kind === "request") proof.requestId = "another-reviewed-request";
    await expect(finalizeExercise(db, request, context, proof)).rejects.toThrow("restore-mismatch");
    expect((await db.doc("systemHealth/backup").get()).data()?.lastRestoreVerifiedAt).toBeUndefined();
  });

  it("rejects a valid local proof when the saved export context disagrees", async () => {
    const { context } = await exported();
    const proof = verifiedRestore(context, { restored: context.documentCount, sha256: context.sha256 }, request);
    await db.doc("systemHealth/backupVerification/requests/synthetic-backup-check").update({ "context.objectGeneration": "999" });
    await expect(finalizeExercise(db, request, context, proof)).rejects.toThrow("request-conflict");
  });

  it("preserves the historical successful backup and restore after a failure", async () => {
    await db.doc("systemHealth/backup").set({ lastSuccessAt: 100, lastVerifiedAt: 101, lastRestoreVerifiedAt: 102,
      restoredBackup: { createdAt: 99, sha256: "a".repeat(64), documentCount: 3 } });
    const { lease } = await exported();
    await failExercise(db, request, lease, "SYNTHETIC-PRIVATE-TEXT");
    expect((await db.doc("systemHealth/backup").get()).data()).toMatchObject({
      state: "error", leaseUntil: 0, lastSuccessAt: 100, lastVerifiedAt: 101, lastRestoreVerifiedAt: 102,
      error: "Backup verification: unexpected", restoredBackup: { createdAt: 99, documentCount: 3 },
    });
  });

  it("never overwrites a later daily run after the exercise lease expires", async () => {
    const { context, lease } = await exported();
    const proof = verifiedRestore(context, { restored: context.documentCount, sha256: context.sha256 }, request);
    const future = Date.now() + LEASE_MS + 1000;
    await db.doc("systemHealth/backup").set({ runId: "later-daily-run", leaseUntil: future + 300_000, state: "running" }, { merge: true });
    await expect(finalizeExercise(db, request, context, proof, future)).rejects.toThrow("lease-lost");
    expect(await failExercise(db, request, lease, "restore-not-verified", future)).toBe(false);
    expect((await db.doc("systemHealth/backup").get()).data()).toMatchObject({ runId: "later-daily-run", state: "running" });
  });

  it("also rejects late finalization if no newer run has acquired the expired lease", async () => {
    const { context } = await exported();
    const proof = verifiedRestore(context, { restored: context.documentCount, sha256: context.sha256 }, request);
    await expect(finalizeExercise(db, request, context, proof, Date.now() + LEASE_MS + 1000)).rejects.toThrow("lease-lost");
  });
});

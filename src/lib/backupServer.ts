import "server-only";
import { randomUUID } from "node:crypto";
import { adminDb, adminBucket } from "./firebase/admin";
import { makeBackup, readBackup } from "./backup";
import { notifyError } from "./notifyError";

export async function runBackup() {
  const db = adminDb(), health = db.doc("systemHealth/backup"), runId = randomUUID(), now = Date.now();
  const acquired = await db.runTransaction(async tx => {
    const previous = (await tx.get(health)).data();
    if ((previous?.leaseUntil ?? 0) > now) return false;
    tx.set(health, { state: "running", startedAt: now, leaseUntil: now + 300_000, runId, error: null }, { merge: true }); return true;
  });
  if (!acquired) return { state: "running" };
  const finish = (patch: Record<string, unknown>) => db.runTransaction(async tx => {
    if ((await tx.get(health)).data()?.runId !== runId) return false;
    tx.set(health, patch, { merge: true });
    return true;
  });
  try {
    const file = await makeBackup(db), bucket = adminBucket(process.env.FIREBASE_BACKUP_BUCKET);
    const path = `backups/backup-${new Date(now).toISOString().slice(0, 10)}-${runId}.json`;
    const raw = JSON.stringify(file);
    if (Buffer.byteLength(raw) > 50 * 1024 * 1024) throw new Error("La copia supera el tamaño permitido. Configura una copia administrada.");
    await bucket.file(path).save(raw, { contentType: "application/json", resumable: false, metadata: { cacheControl: "private, no-store" } });
    const [download] = await bucket.file(path).download();
    const verified = readBackup(download.toString("utf8"), db);
    if (verified.sha256 !== file.sha256) throw new Error("El archivo guardado no coincide con la copia.");
    if (!await finish({ state: "ok", leaseUntil: 0, lastSuccessAt: Date.now(), backupCreatedAt: verified.createdAt, lastVerifiedAt: Date.now(), documentCount: verified.documents.length, version: 2, path, sha256: verified.sha256, error: null })) return { state: "running" };
    // Only prune after a new copy has been saved AND read back successfully.
    const [files] = await bucket.getFiles({ prefix: "backups/backup-" }).catch(() => [[]]);
    for (const old of files) {
      const day = old.name.match(/^backups\/backup-(\d{4}-\d{2}-\d{2})-/)?.[1];
      if (day && Date.parse(`${day}T00:00:00Z`) < now - 30 * 86_400_000) await old.delete().catch(() => {});
    }
    return { state: "ok", documentCount: verified.documents.length };
  } catch (e) {
    const error = e instanceof Error ? e.message : "No se pudo completar la copia.";
    await finish({ state: "error", leaseUntil: 0, error: error.slice(0, 250), failedAt: Date.now() });
    await notifyError("Copia de seguridad incompleta", e);
    return { state: "error" };
  }
}

export async function backupStatus() {
  const d = (await adminDb().doc("systemHealth/backup").get()).data();
  const createdAt = d?.backupCreatedAt ?? d?.lastSuccessAt;
  return { state: d?.state ?? "unknown", lastSuccessAt: d?.lastSuccessAt ?? null, lastVerifiedAt: d?.lastVerifiedAt ?? null, documentCount: d?.documentCount ?? null, error: d?.error ?? null, stale: !createdAt || Date.now() - createdAt > 36 * 3_600_000,
    lastRestoreVerifiedAt: d?.lastRestoreVerifiedAt ?? null,
    restoredBackup: d?.restoredBackup ? { createdAt: d.restoredBackup.createdAt, sha256: d.restoredBackup.sha256, documentCount: d.restoredBackup.documentCount } : null,
  };
}

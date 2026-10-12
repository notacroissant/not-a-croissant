import "server-only";
import { randomUUID } from "node:crypto";
import { adminAuth, adminBucket, adminDb } from "./firebase/admin";
import { createRecoveryCopy, pruneRecoveryCopies } from "./recoveryBackupCore";
import { notifyError } from "./notifyError";

export async function runRecoveryBackup() {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return { state: "error" };
  const db = adminDb(), health = db.doc("systemHealth/recoveryBackup"), runId = randomUUID(), now = Date.now();
  const acquired = await db.runTransaction(async tx => {
    if (((await tx.get(health)).data()?.leaseUntil ?? 0) > now) return false;
    tx.set(health, { state: "running", runId, leaseUntil: now + 300_000, startedAt: now, error: null }, { merge: true });
    return true;
  });
  if (!acquired) return { state: "running" };
  const finish = (patch: Record<string, unknown>) => db.runTransaction(async tx => {
    const current = (await tx.get(health)).data();
    if (current?.runId !== runId || current.leaseUntil < Date.now()) return false;
    tx.set(health, patch, { merge: true }); return true;
  });
  try {
    const result = await createRecoveryCopy(adminAuth(), adminBucket(), adminBucket(process.env.FIREBASE_BACKUP_BUCKET), runId, now, now + 240_000);
    let retentionWarning: string | null = null;
    try { await pruneRecoveryCopies(adminBucket(process.env.FIREBASE_BACKUP_BUCKET), now, now + 265_000); }
    catch { retentionWarning = "La copia está comprobada, pero no se completó la limpieza de respaldos antiguos."; }
    if (!await finish({ ...result, state: "ok", leaseUntil: 0, backupCreatedAt: now, lastVerifiedAt: Date.now(), error: null, retentionWarning })) return { state: "running" };
    if (retentionWarning) await notifyError("Revisar retención de respaldos", new Error(retentionWarning));
    return { state: "ok" };
  } catch {
    const error = "No se completó el respaldo de cuentas y archivos. Revisa los permisos de lectura de Auth y de acceso privado a Storage, el tamaño de los archivos y el límite de ejecución.";
    await finish({ state: "error", leaseUntil: 0, failedAt: Date.now(), error });
    await notifyError("Respaldo de cuentas y archivos incompleto", new Error(error));
    return { state: "error" };
  }
}

export async function recoveryBackupStatus() {
  const d = (await adminDb().doc("systemHealth/recoveryBackup").get()).data();
  return { state: d?.state ?? "unknown", createdAt: d?.backupCreatedAt ?? null, verifiedAt: d?.lastVerifiedAt ?? null,
    accountCount: d?.accountCount ?? null, fileCount: d?.fileCount ?? null, bytes: d?.bytes ?? null,
    lastIdentityRestoreAt: d?.lastIdentityRestoreAt ?? null, restoredAccounts: d?.restoredAccounts ?? null,
    passwordResetCount: d?.passwordResetCount ?? null, mfaRecoveryCount: d?.mfaRecoveryCount ?? null,
    error: d?.error ?? null, retentionWarning: d?.retentionWarning ?? null, stale: !d?.backupCreatedAt || Date.now() - d.backupCreatedAt > 36 * 3_600_000 };
}

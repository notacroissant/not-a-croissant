/**
 * Reviewed, one-request backup exercise. No cron, email, pruning, IAM changes,
 * customer-data output, or production restore. Node 24 reads the pure TS core.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile, appendFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cert, deleteApp, initializeApp } from "firebase-admin/app";
import { Firestore, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { makeBackup, readBackup, restoreBackupInEmulator } from "../src/lib/backupCore.ts";

export const EXPECTED_PROJECT = "not-acroissant";
export const EXPECTED_BUCKET = "not-acroissant.firebasestorage.app";
export const RESTORE_PROJECT = "demo-nac-backup-check";
export const RESTORE_HOST = "127.0.0.1:8187";
export const LEASE_MS = 30 * 60 * 1000;
export const MAX_BYTES = 50 * 1024 * 1024;
const SHA = /^[a-f0-9]{64}$/;
const REQUEST_ID = /^[a-z0-9][a-z0-9-]{5,79}$/;
const RUN_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const CODES = new Set([
  "invalid-request", "production-environment", "project-mismatch", "bucket-mismatch",
  "missing-credential", "restore-environment", "restore-credential", "invalid-context",
  "lease-busy", "lease-lost", "empty-export", "copy-too-large", "invalid-object",
  "copy-mismatch", "restore-mismatch", "restore-not-verified", "request-conflict",
  "invalid-work-directory", "permission-denied", "not-found", "service-unavailable", "request-rejected", "unexpected",
]);

export class BackupExerciseError extends Error {
  constructor(code) { super(CODES.has(code) ? code : "unexpected"); this.code = this.message; }
}
function fail(code) { throw new BackupExerciseError(code); }
export function safeErrorCode(error) {
  if (error instanceof BackupExerciseError && CODES.has(error.code)) return error.code;
  const code = Number(error?.code);
  if (code === 7 || code === 401 || code === 403) return "permission-denied";
  if (code === 5 || code === 404) return "not-found";
  if ([4, 8, 14, 429, 500, 502, 503, 504].includes(code)) return "service-unavailable";
  if ([3, 400, 409, 412].includes(code)) return "request-rejected";
  return "unexpected";
}
const isTime = (value) => Number.isSafeInteger(value) && value > 0;
const isCount = (value) => Number.isSafeInteger(value) && value > 0 && value <= 25_000;
const rawSha = (raw) => createHash("sha256").update(raw).digest("hex");

export function validateRequest(value) {
  if (!value || value.version !== 1 || !REQUEST_ID.test(value.requestId || "") ||
      Object.keys(value).sort().join(",") !== "bucket,projectId,requestId,version") fail("invalid-request");
  if (value.projectId !== EXPECTED_PROJECT) fail("project-mismatch");
  if (value.bucket !== EXPECTED_BUCKET) fail("bucket-mismatch");
  return { version: 1, requestId: value.requestId, projectId: EXPECTED_PROJECT, bucket: EXPECTED_BUCKET };
}

/** Explicit credential only; never ADC and never an emulator for the export. */
export function productionCredential(env, request) {
  validateRequest(request);
  if (Object.keys(env).some((key) => /EMULATOR/.test(key) && env[key]) ||
      env.GOOGLE_APPLICATION_CREDENTIALS || env.GOOGLE_GHA_CREDS_PATH) fail("production-environment");
  if (env.FIREBASE_PROJECT_ID !== EXPECTED_PROJECT) fail("project-mismatch");
  if (!env.FIREBASE_SERVICE_ACCOUNT) fail("missing-credential");
  let key;
  try { key = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT); } catch { fail("missing-credential"); }
  if (key?.type !== "service_account" || typeof key.private_key !== "string" ||
      !key.private_key || typeof key.client_email !== "string" || !key.client_email) fail("missing-credential");
  if (key.project_id !== EXPECTED_PROJECT) fail("project-mismatch");
  for (const name of ["FIREBASE_BACKUP_BUCKET", "FIREBASE_STORAGE_BUCKET", "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET"]) {
    if (env[name] && env[name] !== EXPECTED_BUCKET) fail("bucket-mismatch");
  }
  return { projectId: key.project_id, clientEmail: key.client_email, privateKey: key.private_key };
}

/** The workflow also uses env -i: no inherited token, proxy, or ADC fallback. */
export function assertRestoreEnvironment(env, projectId = RESTORE_PROJECT, adcFiles = []) {
  if (projectId !== RESTORE_PROJECT || env.FIRESTORE_EMULATOR_HOST !== RESTORE_HOST ||
      env.NODE_OPTIONS || env.HTTP_PROXY || env.HTTPS_PROXY || env.ALL_PROXY ||
      env.GCE_METADATA_HOST || env.GCE_METADATA_IP ||
      Object.keys(env).some((key) => /EMULATOR/.test(key) && key !== "FIRESTORE_EMULATOR_HOST" && env[key])) fail("restore-environment");
  if (Object.keys(env).some((key) => /(TOKEN|SECRET|CREDENTIAL|PRIVATE_KEY|SERVICE_ACCOUNT)/i.test(key) && env[key]) ||
      adcFiles.some((path) => existsSync(path))) fail("restore-credential");
}

function refs(db, request) {
  return [db.doc("systemHealth/backup"), db.doc(`systemHealth/backupVerification/requests/${request.requestId}`)];
}

function validateLease(value, request) {
  const pathPattern = new RegExp(`^backups/backup-\\d{4}-\\d{2}-\\d{2}-verification-${request.requestId}\\.json$`);
  if (!value || value.requestId !== request.requestId || !RUN_ID.test(value.runId || "") ||
      !pathPattern.test(value.objectPath || "") || !isTime(value.startedAt)) fail("invalid-context");
  return { requestId: value.requestId, runId: value.runId, objectPath: value.objectPath, startedAt: value.startedAt };
}

export function validateContext(value, request) {
  const lease = validateLease(value, request);
  if (!isTime(value.backupCreatedAt) || !isTime(value.storageVerifiedAt) ||
      !isCount(value.documentCount) || !SHA.test(value.sha256 || "") || !SHA.test(value.objectSha256 || "") ||
      !/^\d+$/.test(value.objectGeneration || "") || !Number.isSafeInteger(value.bytes) ||
      value.bytes < 1 || value.bytes > MAX_BYTES) fail("invalid-context");
  return { ...lease, backupCreatedAt: value.backupCreatedAt, storageVerifiedAt: value.storageVerifiedAt,
    documentCount: value.documentCount, sha256: value.sha256, objectSha256: value.objectSha256,
    objectGeneration: value.objectGeneration, bytes: value.bytes };
}

export function validateReceipt(value, request) {
  if (!value || value.version !== 1 || value.requestId !== request.requestId || value.restorePassed !== true ||
      !isTime(value.backupCreatedAt) || !isTime(value.storageVerifiedAt) || !isTime(value.restoreVerifiedAt) ||
      !isTime(value.finalizedAt) || !isCount(value.documentCount) || !SHA.test(value.sha256 || "") ||
      !SHA.test(value.objectSha256 || "") || !/^\d+$/.test(value.objectGeneration || "") ||
      !new RegExp(`^backups/backup-\\d{4}-\\d{2}-\\d{2}-verification-${request.requestId}\\.json$`).test(value.objectPath || "")) fail("invalid-context");
  // Deliberately select fields; never return an arbitrary Firestore map to logs.
  return { version: 1, requestId: request.requestId, backupCreatedAt: value.backupCreatedAt,
    storageVerifiedAt: value.storageVerifiedAt, restoreVerifiedAt: value.restoreVerifiedAt,
    finalizedAt: value.finalizedAt, documentCount: value.documentCount, sha256: value.sha256,
    objectSha256: value.objectSha256, objectPath: value.objectPath,
    objectGeneration: value.objectGeneration, restorePassed: true };
}

export async function acquireExercise(db, request, now = Date.now(), runId = randomUUID()) {
  validateRequest(request);
  const [health, record] = refs(db, request);
  return db.runTransaction(async (tx) => {
    const [healthSnap, recordSnap] = await tx.getAll(health, record);
    const previous = recordSnap.data();
    if (previous?.state === "verified") return { completed: true, receipt: validateReceipt(previous.receipt, request) };
    if ((healthSnap.data()?.leaseUntil || 0) > now) fail("lease-busy");
    if (previous && (previous.projectId !== request.projectId || previous.bucket !== request.bucket)) fail("request-conflict");
    const lease = validateLease({ requestId: request.requestId, runId, startedAt: now,
      objectPath: previous?.objectPath || `backups/backup-${new Date(now).toISOString().slice(0, 10)}-verification-${request.requestId}.json` }, request);
    tx.set(health, { state: "running", runId, startedAt: now, leaseUntil: now + LEASE_MS, error: null }, { merge: true });
    tx.set(record, { ...lease, state: "running", projectId: request.projectId, bucket: request.bucket, error: null }, { merge: true });
    return { completed: false, lease };
  });
}

async function ownedTransaction(db, request, lease, update, now = Date.now()) {
  const [health, record] = refs(db, request);
  return db.runTransaction(async (tx) => {
    const [healthSnap, recordSnap] = await tx.getAll(health, record);
    if (healthSnap.data()?.runId !== lease.runId || recordSnap.data()?.runId !== lease.runId ||
        (healthSnap.data()?.leaseUntil || 0) <= now) fail("lease-lost");
    return update(tx, health, record, recordSnap.data(), healthSnap.data());
  });
}

function objectExpectation(metadata, request) {
  const m = metadata?.metadata || {};
  const expectation = { sha256: m.backupSha256, objectSha256: m.objectSha256,
    documentCount: Number(m.documentCount), backupCreatedAt: Number(m.backupCreatedAt), bytes: Number(metadata?.size) };
  if (m.backupRequestId !== request.requestId || !SHA.test(expectation.sha256 || "") ||
      !SHA.test(expectation.objectSha256 || "") || !isCount(expectation.documentCount) ||
      !isTime(expectation.backupCreatedAt) || !/^\d+$/.test(metadata?.generation || "") ||
      !Number.isSafeInteger(expectation.bytes) || expectation.bytes < 1) fail("invalid-object");
  if (expectation.bytes > MAX_BYTES) fail("copy-too-large");
  return expectation;
}

export function verifyRawCopy(raw, db, expected) {
  if (Buffer.byteLength(raw) > MAX_BYTES) fail("copy-too-large");
  const file = readBackup(raw, db);
  if (file.sha256 !== expected.sha256 || rawSha(raw) !== expected.objectSha256 ||
      file.documents.length !== expected.documentCount || file.createdAt !== expected.backupCreatedAt ||
      Buffer.byteLength(raw) !== expected.bytes) fail("copy-mismatch");
  return file;
}

/** A retry reuses its immutable object. No list/delete/overwrite operations. */
export async function createAndVerifyCopy(db, bucket, request, lease, now = () => Date.now()) {
  validateLease(lease, request);
  const object = bucket.file(lease.objectPath);
  let metadata;
  try { [metadata] = await object.getMetadata(); } catch (error) { if (Number(error?.code) !== 404) throw error; }
  let original;
  if (!metadata) {
    const file = await makeBackup(db);
    if (!file.documents.length) fail("empty-export");
    const raw = JSON.stringify(file);
    if (Buffer.byteLength(raw) > MAX_BYTES) fail("copy-too-large");
    original = { sha256: file.sha256, objectSha256: rawSha(raw), documentCount: file.documents.length,
      backupCreatedAt: file.createdAt, bytes: Buffer.byteLength(raw) };
    await ownedTransaction(db, request, lease, () => true, now());
    await object.save(raw, { resumable: false, contentType: "application/json",
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { cacheControl: "private, no-store", metadata: {
        backupRequestId: request.requestId, backupSha256: original.sha256,
        objectSha256: original.objectSha256, documentCount: String(original.documentCount),
        backupCreatedAt: String(original.backupCreatedAt),
      } } });
    [metadata] = await object.getMetadata();
  }
  const expected = objectExpectation(metadata, request);
  if (original && Object.keys(original).some((key) => original[key] !== expected[key])) fail("copy-mismatch");
  // Pin the generation that was inspected: a concurrent replacement cannot be
  // silently downloaded instead. SDK download also verifies its CRC checksum.
  const [download] = await bucket.file(lease.objectPath, { generation: metadata.generation }).download();
  const raw = download.toString("utf8");
  verifyRawCopy(raw, db, expected);
  const context = validateContext({ ...lease, ...expected, objectGeneration: metadata.generation, storageVerifiedAt: now() }, request);
  await ownedTransaction(db, request, lease, (tx, _health, record) => tx.set(record, { state: "exported", context }, { merge: true }), now());
  return { context, raw };
}

export function verifiedRestore(context, result, request, now = Date.now()) {
  context = validateContext(context, request);
  if (result?.restored !== context.documentCount || result?.sha256 !== context.sha256) fail("restore-mismatch");
  return { requestId: request.requestId, runId: context.runId, sha256: context.sha256,
    objectSha256: context.objectSha256, backupCreatedAt: context.backupCreatedAt,
    documentCount: context.documentCount, restored: result.restored, restoreVerifiedAt: now, restorePassed: true };
}

export async function finalizeExercise(db, request, context, result, now = Date.now()) {
  context = validateContext(context, request);
  if (result?.requestId !== request.requestId || result?.runId !== context.runId || result?.restorePassed !== true ||
      result?.objectSha256 !== context.objectSha256 || result?.backupCreatedAt !== context.backupCreatedAt ||
      result?.documentCount !== context.documentCount || !isTime(result?.restoreVerifiedAt)) fail("restore-mismatch");
  verifiedRestore(context, result, request, result.restoreVerifiedAt);
  const receipt = validateReceipt({ ...context, version: 1, restoreVerifiedAt: result.restoreVerifiedAt,
    finalizedAt: now, restorePassed: true }, request);
  await ownedTransaction(db, request, context, (tx, health, record, previous, previousHealth) => {
    const saved = validateContext(previous?.context, request);
    if (previous?.state !== "exported" || Object.keys(context).some((key) => context[key] !== saved[key])) fail("request-conflict");
    const previousCreatedAt = previousHealth?.backupCreatedAt ?? previousHealth?.lastSuccessAt ?? 0;
    // A retry may restore an older immutable object. Verification does not make
    // its data newer, and it must not replace a more recent daily backup.
    const latest = context.backupCreatedAt >= previousCreatedAt ? {
      lastSuccessAt: context.backupCreatedAt, backupCreatedAt: context.backupCreatedAt,
      lastVerifiedAt: context.storageVerifiedAt, documentCount: context.documentCount,
      version: 2, path: context.objectPath, sha256: context.sha256,
    } : {};
    tx.set(health, { ...latest, state: "ok", leaseUntil: 0, error: null,
      lastRestoreVerifiedAt: result.restoreVerifiedAt,
      restoredBackup: { createdAt: context.backupCreatedAt, sha256: context.sha256, documentCount: context.documentCount },
    }, { merge: true });
    tx.set(record, { state: "verified", receipt, error: null }, { merge: true });
  }, now);
  return receipt;
}

export async function failExercise(db, request, lease, code, now = Date.now()) {
  const [health, record] = refs(db, request);
  const error = CODES.has(code) ? code : "unexpected";
  return db.runTransaction(async (tx) => {
    const [healthSnap, recordSnap] = await tx.getAll(health, record);
    if (healthSnap.data()?.runId !== lease.runId || recordSnap.data()?.runId !== lease.runId || recordSnap.data()?.state === "verified") return false;
    tx.set(health, { state: "error", leaseUntil: 0, failedAt: now, error: `Backup verification: ${error}` }, { merge: true });
    tx.set(record, { state: "error", failedAt: now, error }, { merge: true });
    return true;
  });
}

async function privateWrite(directory, filename, contents) {
  await writeFile(join(directory, filename), contents, { mode: 0o600 });
}
async function readPrivate(directory, filename) {
  const path = join(directory, filename);
  if ((await stat(path)).size > MAX_BYTES) fail("copy-too-large");
  return readFile(path, "utf8");
}

async function run(command) {
  if (!["export", "restore", "finalize", "report"].includes(command)) fail("invalid-request");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const request = validateRequest(JSON.parse(await readFile(join(root, ".github/backup-verification-request.json"), "utf8")));
  if (!process.env.RUNNER_TEMP || !isAbsolute(process.env.RUNNER_TEMP) || process.env.RUNNER_TEMP === "/") fail("invalid-work-directory");
  const directory = join(process.env.RUNNER_TEMP, "nac-backup-exercise");
  process.umask(0o077);
  await mkdir(directory, { recursive: true, mode: 0o700 });

  if (command === "report") {
    if (!existsSync(join(directory, "receipt.json"))) return;
    const receipt = validateReceipt(JSON.parse(await readPrivate(directory, "receipt.json")), request);
    process.stdout.write(`${JSON.stringify(receipt)}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,
      `### Verified backup and isolated restore\n\nRequest: ${receipt.requestId}\n\n` +
      `Backup created (UTC): ${new Date(receipt.backupCreatedAt).toISOString()}\n\n` +
      `Restore verified (UTC): ${new Date(receipt.restoreVerifiedAt).toISOString()}\n\n` +
      `Documents: ${receipt.documentCount}\n\nSHA-256 (documents): ${receipt.sha256}\n\n` +
      `SHA-256 (stored file): ${receipt.objectSha256}\n\nRestore: PASS (empty local demo emulator)\n\n` +
      `Only this receipt is retained in Actions. No dataset or credential artifact was uploaded.\n`);
    return;
  }

  if (command === "restore") {
    assertRestoreEnvironment(process.env, RESTORE_PROJECT, [join(homedir(), ".config/gcloud/application_default_credentials.json")]);
    const context = validateContext(JSON.parse(await readPrivate(directory, "context.json")), request);
    const raw = await readPrivate(directory, "backup.json");
    const validationDb = new Firestore({ projectId: RESTORE_PROJECT, host: RESTORE_HOST, ssl: false });
    try { verifyRawCopy(raw, validationDb, context); } finally { await validationDb.terminate(); }
    const result = await restoreBackupInEmulator(RESTORE_PROJECT, raw);
    await privateWrite(directory, "restore-result.json", JSON.stringify(verifiedRestore(context, result, request)));
    process.stdout.write("Local restore integrity check passed.\n");
    return;
  }

  const credential = productionCredential(process.env, request);
  const app = initializeApp({ projectId: EXPECTED_PROJECT, credential: cert(credential) }, `backup-exercise-${randomUUID()}`);
  const db = getFirestore(app);
  let lease;
  try {
    if (command === "export") {
      const acquired = await acquireExercise(db, request);
      if (acquired.completed) {
        await privateWrite(directory, "receipt.json", JSON.stringify(acquired.receipt));
        if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "already_verified=true\n");
        process.stdout.write("This request was already verified; its existing receipt is retained.\n");
        return;
      }
      lease = acquired.lease;
      await privateWrite(directory, "context.json", JSON.stringify(lease));
      const verified = await createAndVerifyCopy(db, getStorage(app).bucket(EXPECTED_BUCKET), request, lease);
      await privateWrite(directory, "backup.json", verified.raw);
      await privateWrite(directory, "context.json", JSON.stringify(verified.context));
      if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "already_verified=false\n");
      process.stdout.write("Private backup created and read back successfully.\n");
    } else {
      lease = validateLease(JSON.parse(await readPrivate(directory, "context.json")), request);
      if (process.env.RESTORE_OUTCOME !== "success" || !existsSync(join(directory, "restore-result.json"))) fail("restore-not-verified");
      const context = validateContext(JSON.parse(await readPrivate(directory, "context.json")), request);
      const result = JSON.parse(await readPrivate(directory, "restore-result.json"));
      const receipt = await finalizeExercise(db, request, context, result);
      await privateWrite(directory, "receipt.json", JSON.stringify(receipt));
      process.stdout.write("Backup and restore receipt committed.\n");
    }
  } catch (error) {
    if (lease) await failExercise(db, request, lease, safeErrorCode(error)).catch(() => {});
    throw error;
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const phase = ["export", "restore", "finalize", "report"].includes(process.argv[2]) ? process.argv[2] : "unknown";
  run(process.argv[2]).catch((error) => {
    // SDK errors may contain document paths, account names, or response bodies.
    // Never serialize them, their causes, or their stack traces.
    process.stderr.write(`::error::Backup verification failed at ${phase} (${safeErrorCode(error)}).\n`);
    process.exitCode = 1;
  });
}

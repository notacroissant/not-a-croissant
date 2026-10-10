import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Firestore } from "firebase-admin/firestore";
import { afterAll, describe, expect, it } from "vitest";
import {
  EXPECTED_PROJECT, EXPECTED_BUCKET, RESTORE_PROJECT, RESTORE_HOST,
  validateRequest, productionCredential, assertRestoreEnvironment,
  validateContext, validateReceipt, verifyRawCopy, verifiedRestore, safeErrorCode,
} from "../../../scripts/backup-exercise.mjs";
import { encodeBackup } from "../backupCore";

const request = { version: 1, requestId: "synthetic-backup-check", projectId: EXPECTED_PROJECT, bucket: EXPECTED_BUCKET };
const credential = { type: "service_account", project_id: EXPECTED_PROJECT,
  client_email: "synthetic@example.invalid", private_key: "synthetic-not-a-key" };
const env = { FIREBASE_PROJECT_ID: EXPECTED_PROJECT, FIREBASE_SERVICE_ACCOUNT: JSON.stringify(credential) };
const db = new Firestore({ projectId: "demo-nac-backup-unit" });
const temporary = mkdtempSync(join(tmpdir(), "nac-backup-unit-"));
const documents = [{ path: "synthetic/example", value: encodeBackup({ label: "SYNTHETIC-PRIVATE-TEXT", amount: 7 }) }];
const sha256 = createHash("sha256").update(JSON.stringify(documents)).digest("hex");
const raw = JSON.stringify({ version: 2, createdAt: 1_790_000_000_000, documents, sha256 });
const context = {
  requestId: request.requestId, runId: "00000000-0000-4000-8000-000000000001",
  objectPath: "backups/backup-2026-10-10-verification-synthetic-backup-check.json", startedAt: 1_790_000_000_000,
  backupCreatedAt: 1_790_000_000_000, storageVerifiedAt: 1_790_000_001_000,
  documentCount: 1, sha256, objectSha256: createHash("sha256").update(raw).digest("hex"),
  objectGeneration: "1", bytes: Buffer.byteLength(raw),
};
afterAll(async () => { await db.terminate(); rmSync(temporary, { recursive: true, force: true }); });

describe("backup exercise production identity and isolation", () => {
  it("requires the observed project and bucket without an alternate target mode", () => {
    expect(validateRequest(request)).toEqual(request);
    expect(() => validateRequest({ ...request, projectId: "another-project" })).toThrow("project-mismatch");
    expect(() => validateRequest({ ...request, bucket: "another-bucket" })).toThrow("bucket-mismatch");
    expect(() => validateRequest({ ...request, restoreToProduction: true })).toThrow("invalid-request");
    expect(() => validateRequest({ ...request, requestId: "../another" })).toThrow("invalid-request");
  });

  it("checks both the existing project secret and the service account's project", () => {
    expect(productionCredential(env, request).projectId).toBe(EXPECTED_PROJECT);
    expect(() => productionCredential({ ...env, FIREBASE_PROJECT_ID: "another" }, request)).toThrow("project-mismatch");
    expect(() => productionCredential({ ...env, FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ ...credential, project_id: "another" }) }, request)).toThrow("project-mismatch");
    expect(() => productionCredential({ ...env, FIREBASE_SERVICE_ACCOUNT: "SYNTHETIC-SECRET" }, request)).toThrow("missing-credential");
    expect(() => productionCredential({ ...env, FIREBASE_BACKUP_BUCKET: "another" }, request)).toThrow("bucket-mismatch");
  });

  it.each(["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "STORAGE_EMULATOR_HOST", "FIREBASE_EMULATOR_HUB"])(
    "refuses production export when %s could redirect an SDK", (key) => {
      expect(() => productionCredential({ ...env, [key]: "127.0.0.1:8187" }, request)).toThrow("production-environment");
    },
  );

  it("does not accept ADC instead of the reviewed explicit credential", () => {
    expect(() => productionCredential({ ...env, GOOGLE_APPLICATION_CREDENTIALS: "/not-read.json" }, request)).toThrow("production-environment");
    expect(() => productionCredential({ FIREBASE_PROJECT_ID: EXPECTED_PROJECT }, request)).toThrow("missing-credential");
  });

  it.each(["not-acroissant", "demo-another-project"])("rejects restore project %s", (project) => {
    expect(() => assertRestoreEnvironment({ FIRESTORE_EMULATOR_HOST: RESTORE_HOST }, project)).toThrow("restore-environment");
  });

  it.each(["firestore.googleapis.com:443", "192.168.1.10:8187", "127.0.0.1:8080", "localhost:8187", ""])(
    "rejects the restore host %s", (host) => {
      expect(() => assertRestoreEnvironment({ FIRESTORE_EMULATOR_HOST: host }, RESTORE_PROJECT)).toThrow("restore-environment");
    },
  );

  it.each(["GOOGLE_APPLICATION_CREDENTIALS", "FIREBASE_SERVICE_ACCOUNT", "FIREBASE_ADMIN_PRIVATE_KEY", "FIREBASE_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_TOKEN"])(
    "rejects a restore process carrying %s", (key) => {
      expect(() => assertRestoreEnvironment({ FIRESTORE_EMULATOR_HOST: RESTORE_HOST, [key]: "SYNTHETIC-SECRET" })).toThrow("restore-credential");
    },
  );

  it("rejects a local ADC file even when the credential environment is empty", () => {
    const adc = join(temporary, "application_default_credentials.json");
    writeFileSync(adc, "SYNTHETIC-DO-NOT-READ");
    expect(() => assertRestoreEnvironment({ FIRESTORE_EMULATOR_HOST: RESTORE_HOST }, RESTORE_PROJECT, [adc])).toThrow("restore-credential");
    expect(() => assertRestoreEnvironment({ FIRESTORE_EMULATOR_HOST: RESTORE_HOST })).not.toThrow();
  });

  it("rejects proxy and preload settings in the restore environment", () => {
    expect(() => assertRestoreEnvironment({ FIRESTORE_EMULATOR_HOST: RESTORE_HOST, HTTPS_PROXY: "https://example.invalid" })).toThrow("restore-environment");
    expect(() => assertRestoreEnvironment({ FIRESTORE_EMULATOR_HOST: RESTORE_HOST, NODE_OPTIONS: "--require unknown" })).toThrow("restore-environment");
  });
});

describe("exact content and safe backup receipts", () => {
  it("verifies both stored bytes and canonical data, count and timestamp", () => {
    expect(verifyRawCopy(raw, db, context).documents).toHaveLength(1);
    expect(() => verifyRawCopy(raw, db, { ...context, documentCount: 2 })).toThrow("copy-mismatch");
    expect(() => verifyRawCopy(raw, db, { ...context, objectSha256: "f".repeat(64) })).toThrow("copy-mismatch");
    const changedTimestamp = JSON.stringify({ ...JSON.parse(raw), createdAt: context.backupCreatedAt + 1 });
    expect(() => verifyRawCopy(changedTimestamp, db, context)).toThrow("copy-mismatch");
    const changedValue = raw.replace("SYNTHETIC-PRIVATE-TEXT", "SYNTHETIC-CHANGED-TEXT");
    expect(() => verifyRawCopy(changedValue, db, context)).toThrow();
  });

  it("cannot create a passing restore result from a different count or checksum", () => {
    expect(() => verifiedRestore(context, { restored: 2, sha256 }, request)).toThrow("restore-mismatch");
    expect(() => verifiedRestore(context, { restored: 1, sha256: "f".repeat(64) }, request)).toThrow("restore-mismatch");
    expect(verifiedRestore(context, { restored: 1, sha256 }, request)).toMatchObject({ restored: 1, restorePassed: true });
  });

  it("only exposes an allowlisted receipt and context, even if input has private extra fields", () => {
    const restoreVerifiedAt = context.storageVerifiedAt + 1000;
    const receipt = validateReceipt({ ...context, version: 1, restoreVerifiedAt, finalizedAt: restoreVerifiedAt + 1000,
      restorePassed: true, documents, secret: "SYNTHETIC-SECRET" }, request);
    expect(receipt).not.toHaveProperty("documents");
    expect(receipt).not.toHaveProperty("secret");
    expect(JSON.stringify(receipt)).not.toContain("SYNTHETIC-");
    expect(validateContext({ ...context, documents }, request)).not.toHaveProperty("documents");
    expect(() => validateReceipt({ ...receipt, restorePassed: false }, request)).toThrow("invalid-context");
  });

  it("emits static codes instead of raw Google errors, account names or response data", () => {
    expect(safeErrorCode(Object.assign(new Error("SYNTHETIC-PRIVATE-TEXT and SYNTHETIC-SECRET"), { code: 403 }))).toBe("permission-denied");
    expect(safeErrorCode(new Error("SYNTHETIC-PRIVATE-TEXT"))).toBe("unexpected");
    expect(safeErrorCode({ code: "SYNTHETIC-SECRET", message: "SYNTHETIC-PRIVATE-TEXT" })).toBe("unexpected");
  });
});

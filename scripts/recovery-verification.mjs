import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile, appendFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, cert, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { productionCredential, validateRequest, EXPECTED_PROJECT, EXPECTED_BUCKET } from "./backup-exercise.mjs";
import { createRecoveryCopy, readAccounts, importableAccounts, identityDigest, accountCopy } from "../src/lib/recoveryBackupCore.ts";

const PROJECT = "demo-nac-recovery-check", HOST = "127.0.0.1:9097";
const temp = () => {
  if (!process.env.RUNNER_TEMP || !resolve(process.env.RUNNER_TEMP).startsWith("/")) throw new Error("temporary-directory");
  return join(process.env.RUNNER_TEMP, "nac-recovery-verification");
};
const save = (name, data) => writeFile(join(temp(), name), JSON.stringify(data), { mode: 0o600 });
const read = async name => JSON.parse(await readFile(join(temp(), name), "utf8"));
export function assertRecoveryEnvironment(env) {
  if (env.FIREBASE_AUTH_EMULATOR_HOST !== HOST || Object.keys(env).some(k => /EMULATOR/.test(k) && k !== "FIREBASE_AUTH_EMULATOR_HOST" && env[k]) ||
      Object.keys(env).some(k => /(TOKEN|SECRET|CREDENTIAL|PRIVATE_KEY|SERVICE_ACCOUNT|PROXY)/i.test(k) && env[k]) || env.NODE_OPTIONS || env.GCE_METADATA_HOST || env.GCE_METADATA_IP ||
      existsSync(join(homedir(), ".config/gcloud/application_default_credentials.json"))) throw new Error("isolated-emulator-required");
}

async function restore() {
  assertRecoveryEnvironment(process.env);
  const copy = readAccounts(JSON.stringify(await read("accounts.json")));
  const app = initializeApp({ projectId: PROJECT }, "isolated-recovery");
  try {
    const auth = getAuth(app);
    if ((await auth.listUsers(1)).users.length) throw new Error("nonempty-emulator");
    const users = importableAccounts(copy);
    for (let i = 0; i < users.length; i += 1000) {
      if ((await auth.importUsers(users.slice(i, i + 1000))).failureCount) throw new Error("account-import");
    }
    const restored = []; let token;
    do { const page = await auth.listUsers(1000, token); restored.push(...page.users.map(accountCopy)); token = page.pageToken; } while (token);
    const proof = identityDigest(users);
    if (restored.length !== users.length || identityDigest(restored) !== proof) throw new Error("identity-restore-mismatch");
    await save("receipt.json", { accountCount: users.length, identitySha256: proof, passed: true, verifiedAt: Date.now() });
    console.log("Isolated account-identity restore: PASS.");
  } finally { await deleteApp(app); }
}

async function production(phase) {
  const request = validateRequest(JSON.parse(await readFile(new URL("../.github/recovery-verification-request.json", import.meta.url), "utf8")));
  const credential = productionCredential(process.env, request);
  const app = initializeApp({ projectId: EXPECTED_PROJECT, credential: cert(credential) }, "recovery-verification");
  const db = getFirestore(app), bucket = getStorage(app).bucket(EXPECTED_BUCKET);
  const health = db.doc("systemHealth/recoveryBackup"), receiptRef = db.doc(`systemHealth/recoveryVerification/requests/${request.requestId}`);
  let runId;
  try {
    await mkdir(temp(), { recursive: true, mode: 0o700 });
    if (phase === "export") {
      const previous = (await receiptRef.get()).data();
      if (previous?.passed === true) {
        if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "already_verified=true\n");
        console.log("This reviewed request already passed; no new copy was created."); return;
      }
      runId = randomUUID(); const now = Date.now();
      await db.runTransaction(async tx => {
        if (((await tx.get(health)).data()?.leaseUntil ?? 0) > now) throw new Error("lease-busy");
        tx.set(health, { state: "running", runId, startedAt: now, leaseUntil: now + 20 * 60_000, error: null }, { merge: true });
      });
      const result = await createRecoveryCopy(getAuth(app), bucket, bucket, runId, now, now + 6 * 60_000);
      const [manifestBytes] = await bucket.file(result.manifestPath).download();
      const manifest = JSON.parse(manifestBytes.toString());
      const [accountBytes] = await bucket.file(manifest.accounts.path, { generation: manifest.accounts.generation }).download();
      const accounts = readAccounts(accountBytes);
      await save("accounts.json", accounts);
      await save("context.json", { requestId: request.requestId, runId, createdAt: now, result, identitySha256: identityDigest(importableAccounts(accounts)) });
      if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "already_verified=false\n");
      console.log(`Private copies verified: ${result.accountCount} account identities, ${result.fileCount} files, ${result.bytes} bytes.`);
    } else if (phase === "finalize") {
      const context = await read("context.json"); runId = context.runId;
      if (context.requestId !== request.requestId || !/^[a-f0-9-]{36}$/.test(runId)) throw new Error("request-mismatch");
      if (process.env.RESTORE_OUTCOME !== "success") throw new Error("restore-not-verified");
      const receipt = await read("receipt.json");
      if (!receipt.passed || receipt.accountCount !== context.result.accountCount || receipt.identitySha256 !== context.identitySha256) throw new Error("receipt-mismatch");
      await db.runTransaction(async tx => {
        const current = (await tx.get(health)).data();
        if (current?.runId !== runId || current.leaseUntil < Date.now()) throw new Error("lease-lost");
        tx.set(health, { ...context.result, state: "ok", leaseUntil: 0, backupCreatedAt: context.createdAt, lastVerifiedAt: Date.now(),
          lastIdentityRestoreAt: receipt.verifiedAt, restoredAccounts: { createdAt: context.createdAt, count: receipt.accountCount }, error: null }, { merge: true });
        tx.set(receiptRef, { passed: true, verifiedAt: receipt.verifiedAt, accountCount: receipt.accountCount, fileCount: context.result.fileCount,
          bytes: context.result.bytes, identitySha256: receipt.identitySha256, manifestSha256: context.result.sha256 });
      });
      console.log(`Recovery verification: PASS. ${receipt.accountCount} identities restored in isolation; ${context.result.fileCount} archived files read and checked.`);
      const database = (await db.doc("systemHealth/backup").get()).data();
      const databaseTime = database?.backupCreatedAt ?? database?.lastSuccessAt;
      console.log(`Daily database backup: ${database?.state ?? "unknown"}; age ${databaseTime ? Math.floor((Date.now() - databaseTime) / 3_600_000) : "unknown"} hours; ${database?.documentCount ?? 0} documents.`);
      if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `Recovery verification PASS\n\n- Account identities restored: ${receipt.accountCount}\n- Archived files read and checked: ${context.result.fileCount}\n- Bytes: ${context.result.bytes}\n- Manifest SHA-256: ${context.result.sha256}\n- UTC: ${new Date(receipt.verifiedAt).toISOString()}\n\nNo production restore, customer email, credential export, or IAM change.\n`);
    } else throw new Error("unknown-phase");
  } catch (error) {
    const code = Number(error?.code);
    console.error(`Recovery phase ${phase === "export" ? "export" : "finalize"} failed${Number.isInteger(code) && code >= 1 && code <= 599 ? ` (provider code ${code})` : ""}.`);
    if (runId) await db.runTransaction(async tx => {
      if ((await tx.get(health)).data()?.runId === runId) tx.set(health, { state: "error", leaseUntil: 0, failedAt: Date.now(), error: "La comprobación aislada de cuentas y archivos no terminó. Revisa el workflow de verificación." }, { merge: true });
    }).catch(() => {});
    // Do not retain a provider error that could expose identities or credentials.
    // eslint-disable-next-line preserve-caught-error
    throw new Error("verification-failed");
  } finally { await db.terminate(); await deleteApp(app); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  (process.argv[2] === "restore" ? restore() : production(process.argv[2])).catch(() => {
    // Never print SDK errors, user records, paths, causes or credentials.
    console.error("::error::Recovery verification did not complete. No sensitive details are logged."); process.exitCode = 1;
  });
}

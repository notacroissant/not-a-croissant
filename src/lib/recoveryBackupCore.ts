import { createHash } from "node:crypto";
import type { Auth, UserRecord, UserImportRecord } from "firebase-admin/auth";
import type { Bucket, FileMetadata } from "@google-cloud/storage";

export const RECOVERY_PREFIX = "backups/recovery/";
const MAX_USERS = 25_000, MAX_FILES = 5_000, MAX_BYTES = 2 * 1024 ** 3, MAX_FILE_BYTES = 50 * 1024 ** 2;
export const digest = (raw: string | Buffer) => createHash("sha256").update(raw).digest("hex");
export type AccountCopy = UserImportRecord & { needsPasswordReset: boolean; requiresMfaRecovery: boolean; metadata: { creationTime?: string; lastSignInTime?: string } };
type AuthCopy = { version: 1; createdAt: number; mode: "identity-with-password-reset"; users: AccountCopy[]; sha256: string };
export type StoredObject = { name: string; generation: string; copyPath: string; copyGeneration: string; size: number; sha256: string; metadata: FileMetadata };
export type RecoveryManifest = { version: 1; createdAt: number; bucket: string; accounts: { path: string; generation: string; sha256: string; count: number; passwordResetCount: number; mfaRecoveryCount: number }; files: StoredObject[] };

/** Export only recovery identities. Never save password hashes, refresh tokens,
 * MFA secrets or OAuth credentials in the app's normal Storage bucket. */
export function accountCopy(user: UserRecord): AccountCopy {
  const factors = user.multiFactor?.enrolledFactors ?? [];
  return {
    uid: user.uid, email: user.email, emailVerified: user.emailVerified,
    displayName: user.displayName, phoneNumber: user.phoneNumber, photoURL: user.photoURL,
    disabled: user.disabled || factors.length > 0,
    customClaims: user.customClaims,
    providerData: user.providerData.filter(p => p.providerId !== "password").map(p => ({
      uid: p.uid, providerId: p.providerId, email: p.email, displayName: p.displayName, photoURL: p.photoURL,
    })),
    needsPasswordReset: user.providerData.some(p => p.providerId === "password"),
    requiresMfaRecovery: factors.length > 0,
    metadata: { creationTime: user.metadata.creationTime, lastSignInTime: user.metadata.lastSignInTime },
  };
}

export async function exportAccounts(auth: Pick<Auth, "listUsers">, now: number): Promise<AuthCopy> {
  const users: AccountCopy[] = [];
  const tokens = new Set<string>(); let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    users.push(...page.users.map(accountCopy));
    if (users.length > MAX_USERS) throw new Error("account-limit");
    pageToken = page.pageToken;
    if (pageToken && tokens.has(pageToken)) throw new Error("account-pagination");
    if (pageToken) tokens.add(pageToken);
  } while (pageToken);
  users.sort((a, b) => a.uid.localeCompare(b.uid));
  if (new Set(users.map(u => u.uid)).size !== users.length) throw new Error("account-duplicates");
  return { version: 1, createdAt: now, mode: "identity-with-password-reset", users, sha256: digest(JSON.stringify(users)) };
}

export function readAccounts(raw: Buffer | string): AuthCopy {
  const data = JSON.parse(raw.toString()) as AuthCopy;
  if (data.version !== 1 || data.mode !== "identity-with-password-reset" || !Number.isSafeInteger(data.createdAt) ||
      !Array.isArray(data.users) || data.users.length > MAX_USERS || digest(JSON.stringify(data.users)) !== data.sha256 ||
      new Set(data.users.map(u => u.uid)).size !== data.users.length ||
      data.users.some(u => !u.uid || u.uid.length > 128 || (u.requiresMfaRecovery && !u.disabled) ||
        "passwordHash" in u || "passwordSalt" in u || "tokensValidAfterTime" in u)) throw new Error("account-integrity");
  return data;
}

/** Recovery never weakens MFA: these identities stay disabled until an owner
 * verifies and re-enrolls them. Password users use the normal reset flow. */
export function importableAccounts(copy: AuthCopy): UserImportRecord[] {
  return readAccounts(JSON.stringify(copy)).users.map(({ needsPasswordReset: _password, requiresMfaRecovery: _mfa, ...user }) => user);
}

/** Compare the recoverable identity, never password state or fresh login times. */
export function identityDigest(users: UserImportRecord[]) {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)])) : value;
  return digest(JSON.stringify(canonical(users.map(u => ({ uid: u.uid, email: u.email, emailVerified: !!u.emailVerified,
    displayName: u.displayName, phoneNumber: u.phoneNumber, photoURL: u.photoURL, disabled: !!u.disabled,
    customClaims: u.customClaims ?? {}, providerData: [...(u.providerData ?? [])].sort((a, b) => `${a.providerId}:${a.uid}`.localeCompare(`${b.providerId}:${b.uid}`)),
  })).sort((a, b) => a.uid.localeCompare(b.uid)))));
}

async function privateBucket(bucket: Bucket) {
  const [[metadata], [policy]] = await Promise.all([bucket.getMetadata(), bucket.iam.getPolicy({ requestedPolicyVersion: 3 })]);
  if (policy.bindings?.some(binding => binding.members?.some(member => member === "allUsers" || member === "allAuthenticatedUsers"))) throw new Error("public-backup-bucket");
  return metadata.iamConfiguration?.uniformBucketLevelAccess?.enabled === true;
}

async function savePrivate(bucket: Bucket, path: string, raw: string, uniform: boolean) {
  const file = bucket.file(path);
  await file.save(raw, { resumable: false, contentType: "application/json", preconditionOpts: { ifGenerationMatch: 0 },
    ...(uniform ? {} : { predefinedAcl: "private" }), metadata: { cacheControl: "private, no-store", metadata: {} } });
  const [meta] = await file.getMetadata();
  const generation = String(meta.generation ?? "");
  if (!/^\d+$/.test(generation) || meta.metadata?.firebaseStorageDownloadTokens) throw new Error("private-object-metadata");
  const [bytes] = await bucket.file(path, { generation }).download();
  if (digest(bytes) !== digest(raw)) throw new Error("saved-copy-integrity");
  return { generation, bytes };
}

/** Source generations are pinned. Changed originals cannot silently replace a
 * file during copying. Archive objects never inherit public download tokens. */
export async function createRecoveryCopy(auth: Pick<Auth, "listUsers">, source: Bucket, destination: Bucket, runId: string, now: number, deadline: number) {
  if (!/^[a-f0-9-]{36}$/.test(runId)) throw new Error("invalid-run");
  const uniform = await privateBucket(destination);
  const checkTime = () => { if (Date.now() > deadline) throw new Error("recovery-time-limit"); };
  const copy = await exportAccounts(auth, now);
  const snapshotPrefix = `${RECOVERY_PREFIX}snapshots/${new Date(now).toISOString().slice(0, 10)}-${runId}/`;
  const accountPath = `${snapshotPrefix}accounts.json`;
  const accountSaved = await savePrivate(destination, accountPath, JSON.stringify(copy), uniform);
  const verifiedAccounts = readAccounts(accountSaved.bytes);
  const candidates: { name: string; meta: FileMetadata }[] = [];
  let pageToken: string | undefined, total = 0;
  const seenPages = new Set<string>();
  do {
    checkTime();
    const [files, next] = await source.getFiles({ autoPaginate: false, maxResults: 500, pageToken });
    for (const file of files) {
      if (file.name.startsWith("backups/")) continue;
      const [meta] = await file.getMetadata();
      const size = Number(meta.size);
      if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE_BYTES || !/^\d+$/.test(String(meta.generation))) throw new Error("file-metadata");
      total += size; candidates.push({ name: file.name, meta });
      if (candidates.length > MAX_FILES || total > MAX_BYTES) throw new Error("storage-limit");
    }
    pageToken = next?.pageToken;
    if (pageToken && seenPages.has(pageToken)) throw new Error("storage-pagination");
    if (pageToken) seenPages.add(pageToken);
  } while (pageToken);
  const copied: StoredObject[] = [];
  for (let offset = 0; offset < candidates.length; offset += 4) {
    checkTime();
    const batch = await Promise.all(candidates.slice(offset, offset + 4).map(async ({ name, meta }) => {
      const generation = String(meta.generation), size = Number(meta.size);
      const copyPath = `${RECOVERY_PREFIX}objects/${digest(`${source.name}/${name}/${generation}`)}`;
      const target = destination.file(copyPath);
      try {
        await source.file(name, { generation }).copy(target, {
          preconditionOpts: { ifGenerationMatch: 0 }, ...(uniform ? {} : { predefinedAcl: "private" }),
          cacheControl: "private, no-store", contentDisposition: "attachment",
          metadata: { firebaseStorageDownloadTokens: null },
        });
      } catch (error) { if (Number((error as { code?: number }).code) !== 412) throw error; }
      const [saved] = await target.getMetadata();
      if (Number(saved.size) !== size || !meta.crc32c || saved.crc32c !== meta.crc32c || saved.metadata?.firebaseStorageDownloadTokens ||
          (saved.acl ?? []).some(a => a.entity === "allUsers" || a.entity === "allAuthenticatedUsers")) throw new Error("file-copy-integrity");
      const copyGeneration = String(saved.generation ?? "");
      if (!/^\d+$/.test(copyGeneration)) throw new Error("file-generation");
      // A verified read of the archived generation also validates GCS CRC32C.
      const [bytes] = await destination.file(copyPath, { generation: copyGeneration }).download({ decompress: false });
      if (bytes.length !== size) throw new Error("file-copy-size");
      const metadata: FileMetadata = { contentType: meta.contentType, contentEncoding: meta.contentEncoding,
        contentDisposition: meta.contentDisposition, cacheControl: meta.cacheControl, metadata: meta.metadata };
      return { name, generation, copyPath, copyGeneration, size, sha256: digest(bytes), metadata };
    }));
    copied.push(...batch);
  }
  copied.sort((a, b) => a.name.localeCompare(b.name));
  checkTime();
  const manifest: RecoveryManifest = { version: 1, createdAt: now, bucket: source.name,
    accounts: { path: accountPath, generation: accountSaved.generation, sha256: verifiedAccounts.sha256, count: copy.users.length,
      passwordResetCount: copy.users.filter(u => u.needsPasswordReset).length, mfaRecoveryCount: copy.users.filter(u => u.requiresMfaRecovery).length }, files: copied };
  const manifestPath = `${snapshotPrefix}manifest.json`;
  await savePrivate(destination, manifestPath, JSON.stringify(manifest), uniform);
  return { manifestPath, accountCount: copy.users.length, fileCount: copied.length, bytes: total,
    passwordResetCount: manifest.accounts.passwordResetCount, mfaRecoveryCount: manifest.accounts.mfaRecoveryCount,
    sha256: digest(JSON.stringify(manifest)) };
}

/** Delete only this module's expired snapshots and old objects not referenced
 * by any retained manifest. A malformed inventory aborts all pruning. */
export async function pruneRecoveryCopies(bucket: Bucket, now: number, deadline: number) {
  const cutoff = now - 30 * 86_400_000;
  const [files] = await bucket.getFiles({ prefix: RECOVERY_PREFIX, maxResults: 25_001 });
  if (files.length > 25_000) throw new Error("retention-inventory-limit");
  const retained = new Set<string>(), expired: typeof files = [];
  const objectPattern = /^backups\/recovery\/objects\/[a-f0-9]{64}$/;
  for (const file of files) {
    if (Date.now() > deadline) throw new Error("retention-time-limit");
    const snapshot = file.name.match(/^backups\/recovery\/snapshots\/(\d{4}-\d{2}-\d{2})-[a-f0-9-]{36}\/(accounts|manifest)\.json$/);
    if (!snapshot) continue;
    const [snapshotMetadata] = await file.getMetadata();
    if (Date.parse(snapshotMetadata.timeCreated ?? "") < cutoff) { expired.push(file); continue; }
    if (snapshot[2] !== "manifest") continue;
    const [metadata] = await file.getMetadata();
    if (Number(metadata.size) > 20 * 1024 ** 2) throw new Error("retention-manifest-size");
    const [raw] = await file.download();
    const manifest = JSON.parse(raw.toString()) as RecoveryManifest;
    if (manifest.version !== 1 || !Array.isArray(manifest.files) || manifest.files.length > MAX_FILES) throw new Error("retention-manifest");
    for (const object of manifest.files) {
      if (!objectPattern.test(object.copyPath)) throw new Error("retention-object-path");
      retained.add(object.copyPath);
    }
  }
  for (const file of files) {
    if (!objectPattern.test(file.name) || retained.has(file.name)) continue;
    const [metadata] = await file.getMetadata();
    if (Date.parse(metadata.timeCreated ?? "") < cutoff) expired.push(file);
  }
  for (const file of expired) {
    if (Date.now() > deadline) throw new Error("retention-time-limit");
    const [metadata] = await file.getMetadata();
    await file.delete({ ifGenerationMatch: metadata.generation });
  }
  return { deleted: expired.length };
}

import { describe, expect, it } from "vitest";
import type { Auth, UserRecord } from "firebase-admin/auth";
import type { Bucket } from "@google-cloud/storage";
import { accountCopy, createRecoveryCopy, digest, exportAccounts, importableAccounts, pruneRecoveryCopies, readAccounts } from "../recoveryBackupCore";

const now = Date.now(), run = "11111111-1111-4111-8111-111111111111";
const user = (over = {}) => ({ uid: "owner", email: "owner@example.invalid", emailVerified: true, disabled: false,
  providerData: [{ uid: "owner@example.invalid", providerId: "password", email: "owner@example.invalid" }],
  passwordHash: "SENSITIVE-HASH", passwordSalt: "SENSITIVE-SALT", tokensValidAfterTime: "SENSITIVE-TOKEN-TIME",
  customClaims: { admin: true }, metadata: { creationTime: new Date(now).toUTCString() }, ...over } as unknown as UserRecord);
const auth = { listUsers: async () => ({ users: [user()] }) } as Pick<Auth, "listUsers">;
type ObjectData = { bytes: Buffer; metadata: Record<string, any> };
function memoryBucket() {
  const objects = new Map<string, ObjectData>(); let sequence = 0, publicAccess = false, corrupt = false;
  const put = (name: string, bytes: Buffer, metadata: Record<string, any> = {}) => {
    const generation = String(++sequence);
    objects.set(name, { bytes, metadata: { ...metadata, generation, size: String(bytes.length), crc32c: digest(bytes).slice(0, 8), timeCreated: metadata.timeCreated ?? new Date(now).toISOString() } });
  };
  const bucket: any = { name: "synthetic-private-bucket", getMetadata: async () => [{ iamConfiguration: { uniformBucketLevelAccess: { enabled: true } } }],
    iam: { getPolicy: async () => [{ bindings: publicAccess ? [{ role: "roles/storage.objectViewer", members: ["allUsers"] }] : [] }] },
    getFiles: async (options: any = {}) => [[...objects.keys()].filter(name => !options.prefix || name.startsWith(options.prefix)).map(name => bucket.file(name)), null],
    file: (name: string, options: any = {}) => ({ name,
      save: async (raw: string, settings: any) => { if (objects.has(name)) throw { code: 412 }; put(name, Buffer.from(raw), settings.metadata); },
      getMetadata: async () => { const value = objects.get(name); if (!value) throw { code: 404 }; return [value.metadata]; },
      download: async () => { const value = objects.get(name)!; if (options.generation && value.metadata.generation !== options.generation) throw new Error("generation changed"); return [corrupt && name.includes("accounts.json") ? Buffer.from("corrupt") : value.bytes]; },
      copy: async (target: any, settings: any) => { const source = objects.get(name)!; if (options.generation !== source.metadata.generation) throw new Error("unpinned source"); if (objects.has(target.name)) throw { code: 412 }; put(target.name, source.bytes, { ...source.metadata, ...settings, metadata: settings.metadata, acl: [] }); },
      delete: async (settings: any) => { if (objects.get(name)?.metadata.generation !== settings.ifGenerationMatch) throw new Error("generation changed"); objects.delete(name); },
    }),
  };
  return { bucket: bucket as Bucket, objects, put, setPublic: () => { publicAccess = true; }, corrupt: () => { corrupt = true; } };
}

describe("private recovery backups", () => {
  it("preserves identities and providers without password secrets, and never weakens MFA", () => {
    const copy = accountCopy(user({ multiFactor: { enrolledFactors: [{ uid: "mfa-factor" }] } }));
    expect(copy.disabled).toBe(true); expect(copy.requiresMfaRecovery).toBe(true); expect(copy.needsPasswordReset).toBe(true);
    expect(copy.customClaims).toEqual({ admin: true }); expect(JSON.stringify(copy)).not.toContain("SENSITIVE");
    expect(accountCopy(user({ providerData: [{ uid: "google-id", providerId: "google.com" }] })).providerData?.[0].uid).toBe("google-id");
  });
  it("reads all account pages, validates integrity, and produces importable identities", async () => {
    const paged = { listUsers: async (_limit: number, token?: string) => token ? { users: [user({ uid: "second" })] } : { users: [user()], pageToken: "next" } } as Pick<Auth, "listUsers">;
    const copy = await exportAccounts(paged, now);
    expect(readAccounts(JSON.stringify(copy)).users).toHaveLength(2);
    expect(importableAccounts(copy)[0]).not.toHaveProperty("needsPasswordReset");
    expect(() => readAccounts(JSON.stringify({ ...copy, users: [] }))).toThrow("account-integrity");
  });
  it("copies immutable files without download tokens and verifies stored bytes; unchanged files are reused", async () => {
    const mem = memoryBucket();
    mem.put("site-media/product.png", Buffer.from("synthetic-image"), { metadata: { firebaseStorageDownloadTokens: "PUBLIC-TOKEN" }, contentType: "image/png" });
    mem.put("backups/existing.json", Buffer.from("DO-NOT-COPY"));
    const first = await createRecoveryCopy(auth, mem.bucket, mem.bucket, run, now, now + 60_000);
    expect(first.accountCount).toBe(1); expect(first.fileCount).toBe(1);
    const manifest = JSON.parse(mem.objects.get(first.manifestPath)!.bytes.toString());
    expect(mem.objects.get(manifest.files[0].copyPath)!.metadata.metadata.firebaseStorageDownloadTokens).toBeNull();
    expect(manifest.files[0].sha256).toBe(digest("synthetic-image"));
    expect(manifest.accounts.passwordResetCount).toBe(1);
    expect(mem.objects.get(manifest.accounts.path)!.bytes.toString()).not.toContain("SENSITIVE");
    await createRecoveryCopy(auth, mem.bucket, mem.bucket, "22222222-2222-4222-8222-222222222222", now, now + 60_000);
    expect([...mem.objects.keys()].filter(p => p.startsWith("backups/recovery/objects/"))).toHaveLength(1);
  });
  it("refuses a public backup bucket before writing account data", async () => {
    const mem = memoryBucket(); mem.setPublic();
    await expect(createRecoveryCopy(auth, mem.bucket, mem.bucket, run, now, now + 60_000)).rejects.toThrow("public-backup-bucket");
    expect(mem.objects.size).toBe(0);
  });
  it("does not publish a manifest if readback is corrupt", async () => {
    const mem = memoryBucket(); mem.corrupt();
    await expect(createRecoveryCopy(auth, mem.bucket, mem.bucket, run, now, now + 60_000)).rejects.toThrow("saved-copy-integrity");
    expect([...mem.objects.keys()].some(name => name.endsWith("manifest.json"))).toBe(false);
  });
  it("retains old object versions referenced by a current snapshot and prunes only expired recovery objects", async () => {
    const mem = memoryBucket(), old = new Date(now - 40 * 86_400_000).toISOString();
    const kept = `backups/recovery/objects/${"a".repeat(64)}`, removed = `backups/recovery/objects/${"b".repeat(64)}`;
    mem.put(kept, Buffer.from("kept"), { timeCreated: old }); mem.put(removed, Buffer.from("expired"), { timeCreated: old });
    mem.put("site-media/untouched.png", Buffer.from("original"), { timeCreated: old });
    mem.put(`backups/recovery/snapshots/${new Date(now).toISOString().slice(0, 10)}-${run}/manifest.json`, Buffer.from(JSON.stringify({ version: 1, files: [{ copyPath: kept }] })));
    await pruneRecoveryCopies(mem.bucket, now, now + 60_000);
    expect(mem.objects.has(kept)).toBe(true); expect(mem.objects.has(removed)).toBe(false); expect(mem.objects.has("site-media/untouched.png")).toBe(true);
  });
});

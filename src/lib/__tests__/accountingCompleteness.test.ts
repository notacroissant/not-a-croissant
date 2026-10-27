import { describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import { DEFAULT_ACCOUNTS, defaultLedgerConfig } from "../accounting";

vi.mock("server-only", () => ({}));
vi.mock("../firebase/admin", () => ({ adminDb: vi.fn(), adminBucket: vi.fn() }));
vi.mock("../stripe", () => ({ stripe: {} }));

import { accountingData } from "../accountingServer";

function boundedReadDb(incomplete: string[] = [], synced = true): Firestore {
  const config = { ...defaultLedgerConfig(), complete: synced };
  const db = {
    runTransaction: async (fn: (tx: { get: () => Promise<{ exists: boolean }> }) => Promise<void>) => fn({ get: async () => ({ exists: true }) }),
    doc: () => ({ get: async () => ({ data: () => config }) }),
    collection: (name: string) => {
      const docs = name === "accountingAccounts" ? DEFAULT_ACCOUNTS.map(account => ({ id: account.id, data: () => account })) : [];
      const snapshot = { docs, size: incomplete.includes(name) ? 20_001 : docs.length };
      const query = { get: async () => snapshot, limit: (_limit: number) => query, where: (..._args: unknown[]) => query };
      return query;
    },
  };
  return db as unknown as Firestore;
}

describe("accounting purchase completeness", () => {
  it.each(["accountingAccounts", "accountingEntries", "accountingBills"])("marks purchase reports incomplete when the %s read is truncated", async collection => {
    const result = await accountingData(boundedReadDb([collection]));
    expect(result.purchaseSourcesComplete).toBe(false);
    expect(result.complete).toBe(false);
  });

  it("does not confuse an unrelated incomplete order read with missing expense sources", async () => {
    const result = await accountingData(boundedReadDb(["orders"]));
    expect(result.complete).toBe(false);
    expect(result.purchaseSourcesComplete).toBe(true);
  });

  it("can read purchase sources completely before sales synchronization", async () => {
    const result = await accountingData(boundedReadDb([], false));
    expect(result.complete).toBe(false);
    expect(result.purchaseSourcesComplete).toBe(true);
  });
});

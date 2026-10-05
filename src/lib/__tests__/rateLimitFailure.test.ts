import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ transaction: vi.fn(), doc: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => ({ doc: mocks.doc, runTransaction: mocks.transaction }) }));
import { rateLimit } from "../rateLimit";

beforeEach(() => { vi.resetAllMocks(); mocks.doc.mockReturnValue({ id: "counter" }); });
describe("shared abuse counter failures", () => {
  it("blocks while Firestore is unavailable", async () => {
    mocks.transaction.mockRejectedValue(Object.assign(new Error("unavailable"), { code: 14 }));
    expect(await rateLimit("orders:test", 20, 3600000)).toEqual({ ok: false, retryAfterSec: 30 });
  });
  it("blocks when counter initialization fails", async () => {
    mocks.doc.mockImplementation(() => { throw new Error("configuration unavailable"); });
    expect((await rateLimit("orders:test", 20, 3600000)).ok).toBe(false);
  });
  it("blocks during transaction contention", async () => {
    mocks.transaction.mockRejectedValue(Object.assign(new Error("contention"), { code: 10 }));
    expect(await rateLimit("orders:test", 20, 3600000)).toEqual({ ok: false, retryAfterSec: 5 });
  });
  it("enforces the limit and admits the next window", async () => {
    let data: Record<string, number> | undefined;
    mocks.transaction.mockImplementation(async fn => fn({
      get: async () => ({ exists: !!data, data: () => data }),
      set: (_ref: unknown, value: Record<string, number>) => { data = value; },
      update: (_ref: unknown, value: Record<string, number>) => { data = { ...data, ...value }; },
    }));
    vi.spyOn(Date, "now").mockReturnValue(1000);
    expect((await rateLimit("orders:test", 2, 1000)).ok).toBe(true);
    expect((await rateLimit("orders:test", 2, 1000)).ok).toBe(true);
    expect((await rateLimit("orders:test", 2, 1000)).ok).toBe(false);
    vi.spyOn(Date, "now").mockReturnValue(2000);
    expect((await rateLimit("orders:test", 2, 1000)).ok).toBe(true);
    vi.restoreAllMocks();
  });
});

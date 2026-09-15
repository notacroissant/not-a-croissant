import { afterEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { receiptImageHash } from "../receiptHash";
afterEach(() => vi.unstubAllGlobals());
describe("receipt upload hashing", () => {
  it("identifies the exact uploaded bytes", async () => {
    vi.stubGlobal("crypto", webcrypto);
    expect(await receiptImageHash(new Blob(["abc"]))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("keeps uploading possible if browser hashing is missing or fails", async () => {
    vi.stubGlobal("crypto", {});
    expect(await receiptImageHash(new Blob(["abc"]))).toBeNull();
    vi.stubGlobal("crypto", { subtle: { digest: vi.fn().mockRejectedValue(new Error("unavailable")) } });
    expect(await receiptImageHash(new Blob(["abc"]))).toBeNull();
  });
});

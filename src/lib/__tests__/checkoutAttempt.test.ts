// @vitest-environment jsdom
import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkoutRequestId, clearCheckoutAttempt, hasRecoverableCheckoutAttempt, markCheckoutAttemptSent, recoverableCheckoutRequestId, rememberedSentPickupDate } from "../checkoutAttempt";

const key = "nac_checkout_attempt_v1";
const payload = JSON.stringify({ pickupDate: "2026-10-06", customerPhone: "2125551234", address: "123 Main St", email: "guest@example.com" });
const digest = (data: Uint8Array) => createHash("sha256").update(data).digest();

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("crypto", { randomUUID, subtle: { digest: async (_algorithm: string, data: Uint8Array) => digest(data) } });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("keeps an unsent request ineligible for cutoff recovery, then remembers only its sent date and identity", async () => {
  const requestId = await checkoutRequestId(payload);
  expect(hasRecoverableCheckoutAttempt()).toBe(false);
  expect(await recoverableCheckoutRequestId(payload)).toBeNull();
  expect(rememberedSentPickupDate()).toBeNull();
  expect(await checkoutRequestId(payload)).toBe(requestId);
  markCheckoutAttemptSent(requestId, "2026-10-06");
  expect(hasRecoverableCheckoutAttempt()).toBe(true);
  expect(await recoverableCheckoutRequestId(payload)).toBe(requestId);
  expect(rememberedSentPickupDate()).toBe("2026-10-06");
  expect(Object.keys(JSON.parse(sessionStorage.getItem(key)!)).sort()).toEqual(["fingerprint", "pickupDate", "requestId", "sent"]);
  expect(sessionStorage.getItem(key)).not.toContain("2125551234");
  expect(sessionStorage.getItem(key)).not.toContain("123 Main St");
  expect(sessionStorage.getItem(key)).not.toContain("guest@example.com");
});

it("never recovers or rewrites a stored attempt when the current payload differs", async () => {
  const requestId = await checkoutRequestId(payload);
  markCheckoutAttemptSent(requestId, "2026-10-06");
  const saved = sessionStorage.getItem(key);
  expect(await recoverableCheckoutRequestId(payload + " ")).toBeNull();
  expect(sessionStorage.getItem(key)).toBe(saved);
  expect(await checkoutRequestId(payload + " ")).not.toBe(requestId);
  expect(await recoverableCheckoutRequestId(payload + " ")).toBeNull();
  // A late callback for the replaced request cannot mark the new one as sent.
  markCheckoutAttemptSent(requestId, "2026-10-06");
  expect(rememberedSentPickupDate()).toBeNull();
});

it("allows an exact legacy v1 retry with unknown sent status without inventing its date", async () => {
  const requestId = await checkoutRequestId(payload);
  const { fingerprint } = JSON.parse(sessionStorage.getItem(key)!);
  sessionStorage.setItem(key, JSON.stringify({ fingerprint, requestId }));
  expect(hasRecoverableCheckoutAttempt()).toBe(true);
  expect(await recoverableCheckoutRequestId(payload)).toBe(requestId);
  expect(await recoverableCheckoutRequestId(payload + " ")).toBeNull();
  expect(rememberedSentPickupDate()).toBeNull();
});

it("reads after hashing so clearing an attempt during lookup does not resurrect it", async () => {
  const requestId = await checkoutRequestId(payload);
  markCheckoutAttemptSent(requestId, "2026-10-06");
  let finish!: (result: Uint8Array) => void;
  vi.stubGlobal("crypto", { randomUUID, subtle: { digest: () => new Promise<Uint8Array>(resolve => { finish = resolve; }) } });
  const lookup = recoverableCheckoutRequestId(payload);
  clearCheckoutAttempt();
  finish(digest(new TextEncoder().encode(payload)));
  expect(await lookup).toBeNull();
  expect(sessionStorage.getItem(key)).toBeNull();
});

it.each(["2026-02-30", "2026-10-06T00:00:00Z", "not-a-date"])("does not persist invalid service date %s as sent", async date => {
  const requestId = await checkoutRequestId(payload);
  markCheckoutAttemptSent(requestId, date);
  expect(rememberedSentPickupDate()).toBeNull();
  expect(await recoverableCheckoutRequestId(payload)).toBeNull();
});

it("ignores malformed stored metadata and strips unrelated fields before writing", async () => {
  sessionStorage.setItem(key, "malformed JSON");
  expect(hasRecoverableCheckoutAttempt()).toBe(false);
  expect(rememberedSentPickupDate()).toBeNull();
  expect(await recoverableCheckoutRequestId(payload)).toBeNull();
  const requestId = await checkoutRequestId(payload);
  const saved = JSON.parse(sessionStorage.getItem(key)!);
  sessionStorage.setItem(key, JSON.stringify({ ...saved, address: "unrelated private data" }));
  markCheckoutAttemptSent(requestId, "2026-10-06");
  expect(sessionStorage.getItem(key)).not.toContain("unrelated private data");
});

it("treats unavailable browser storage as optional and never creates a recovery match", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
  const requestId = await checkoutRequestId(payload);
  expect(requestId).toMatch(/^[a-f0-9-]{36}$/);
  expect(() => markCheckoutAttemptSent(requestId, "2026-10-06")).not.toThrow();
  expect(rememberedSentPickupDate()).toBeNull();
  expect(await recoverableCheckoutRequestId(payload)).toBeNull();
  expect(clearCheckoutAttempt).not.toThrow();
});

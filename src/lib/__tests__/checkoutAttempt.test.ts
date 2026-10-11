// @vitest-environment jsdom
import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

function currentCheckout() {
  return {
    order: {
      items: [{ productId: "cf", qty: 1 }], fulfillment: "delivery", timeSlot: "morning", pickupDate: "2026-10-14",
      address: { line1: "123 Main St", city: "Brooklyn", zip: "11211" }, customerPhone: "2125551234",
      paymentMethod: "zelle", checkoutMode: "zelle-link", notes: "Leave at the door", couponCode: "WELCOME",
    },
    guestContact: { name: "Guest customer", email: "guest@example.com" },
  };
}

/** Build the previous UI's literal JSON shape, then hash it directly with Node.
 * Do not seed legacy records through the compatibility helper under test. */
function legacyCheckout(consent: unknown, locale: string) {
  const { order: o, guestContact } = currentCheckout();
  return JSON.stringify({
    order: {
      items: o.items, fulfillment: o.fulfillment, timeSlot: o.timeSlot, pickupDate: o.pickupDate,
      address: o.address, customerPhone: o.customerPhone, smsConsent: consent, smsConsentLocale: locale,
      paymentMethod: o.paymentMethod, checkoutMode: o.checkoutMode, notes: o.notes, couponCode: o.couponCode,
    },
    guestContact,
  });
}
function saveLegacyCheckout(consent: unknown, locale: string, sent: boolean | undefined = true) {
  const requestId = randomUUID();
  sessionStorage.setItem(key, JSON.stringify({
    fingerprint: createHash("sha256").update(legacyCheckout(consent, locale)).digest("hex"), requestId,
    ...(sent !== undefined ? { sent } : {}), ...(sent === true ? { pickupDate: "2026-10-14" } : {}),
  }));
  return requestId;
}

describe("recovery across removal of the SMS fields", () => {
  it.each([[false, "es"], [false, "en"], [true, "es"], [true, "en"]] as const)("recovers real legacy consent=%s locale=%s hashes without rewriting their identity/date", async (consent, locale) => {
    const requestId = saveLegacyCheckout(consent, locale);
    const saved = sessionStorage.getItem(key);
    const current = JSON.stringify(currentCheckout());
    expect(await recoverableCheckoutRequestId(current)).toBe(requestId);
    expect(await checkoutRequestId(current)).toBe(requestId);
    expect(rememberedSentPickupDate()).toBe("2026-10-14");
    expect(sessionStorage.getItem(key)).toBe(saved);
  });

  it("keeps unsent legacy attempts ineligible and unknown legacy attempts recoverable", async () => {
    const current = JSON.stringify(currentCheckout());
    const unsent = saveLegacyCheckout(true, "es", false);
    expect(await recoverableCheckoutRequestId(current)).toBeNull();
    expect(await checkoutRequestId(current)).toBe(unsent);
    const unknown = saveLegacyCheckout(false, "en", undefined);
    const saved = JSON.parse(sessionStorage.getItem(key)!);
    delete saved.sent; delete saved.pickupDate;
    sessionStorage.setItem(key, JSON.stringify(saved));
    expect(await recoverableCheckoutRequestId(current)).toBe(unknown);
    expect(rememberedSentPickupDate()).toBeNull();
  });

  const changes: [string, (value: ReturnType<typeof currentCheckout>) => void][] = [
    ["items", value => { value.order.items[0].qty = 2; }],
    ["address", value => { value.order.address.line1 = "124 Main St"; }],
    ["date", value => { value.order.pickupDate = "2026-10-15"; }],
    ["time slot", value => { value.order.timeSlot = "midday"; }],
    ["payment", value => { value.order.paymentMethod = "card"; }],
    ["phone", value => { value.order.customerPhone = "2125559999"; }],
    ["notes", value => { value.order.notes = "Leave downstairs"; }],
    ["coupon", value => { value.order.couponCode = "DIFFERENT"; }],
    ["mode", value => { value.order.checkoutMode = "different"; }],
    ["guest name", value => { value.guestContact.name = "Another customer"; }],
    ["guest email", value => { value.guestContact.email = "other@example.com"; }],
  ];
  it.each(changes)("does not recover a legacy attempt after a real change to %s", async (_name, change) => {
    const requestId = saveLegacyCheckout(true, "en");
    const saved = sessionStorage.getItem(key);
    const current = currentCheckout();
    change(current);
    const changed = JSON.stringify(current);
    expect(await recoverableCheckoutRequestId(changed)).toBeNull();
    expect(sessionStorage.getItem(key)).toBe(saved);
    expect(await checkoutRequestId(changed)).not.toBe(requestId);
    expect(await recoverableCheckoutRequestId(changed)).toBeNull();
  });

  it.each([["yes", "es"], [true, "fr"]])("does not match historical flags that the old UI never generated: %s/%s", async (consent, locale) => {
    saveLegacyCheckout(consent, String(locale));
    expect(await recoverableCheckoutRequestId(JSON.stringify(currentCheckout()))).toBeNull();
  });

  it.each(["cleared", "replaced"] as const)("does not resurrect a %s record while the last legacy hash is pending", async action => {
    saveLegacyCheckout(true, "en");
    const finish: (() => void)[] = [];
    vi.stubGlobal("crypto", { randomUUID, subtle: { digest: (_algorithm: string, data: Uint8Array) => new Promise<Uint8Array>(resolve => { finish.push(() => resolve(digest(data))); }) } });
    const lookup = recoverableCheckoutRequestId(JSON.stringify(currentCheckout()));
    expect(finish).toHaveLength(5);
    for (const complete of finish.slice(0, 4)) complete();
    await Promise.resolve();
    const replacement = action === "replaced" ? JSON.stringify({ fingerprint: "a".repeat(64), requestId: randomUUID(), sent: true, pickupDate: "2026-10-15" }) : null;
    if (replacement) sessionStorage.setItem(key, replacement);
    else clearCheckoutAttempt();
    finish[4]();
    expect(await lookup).toBeNull();
    expect(sessionStorage.getItem(key)).toBe(replacement);
  });

  it("stores only the modern digest and non-PII metadata for a fresh attempt", async () => {
    const current = JSON.stringify(currentCheckout());
    const requestId = await checkoutRequestId(current);
    markCheckoutAttemptSent(requestId, "2026-10-14");
    expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual({
      fingerprint: createHash("sha256").update(current).digest("hex"), requestId, sent: true, pickupDate: "2026-10-14",
    });
    expect(sessionStorage.getItem(key)).not.toMatch(/guest@example|123 Main|212555|smsConsent|WELCOME/);
  });
});


describe("restored SMS attempt identity", () => {
  const payload = (checked: boolean) => { const checkout = currentCheckout(); return JSON.stringify({ ...checkout, order: { ...checkout.order, smsConsent: checked, smsConsentLocale: "en", smsConsentVersion: "order-sms-2026-10-11" } }); };
  it("requires a new request ID for a changed affirmative choice", async () => {
    const unchecked = await checkoutRequestId(payload(false));
    expect(await checkoutRequestId(payload(true))).not.toBe(unchecked);
  });
  it("recovers an old request only with the restored box unchecked", async () => {
    const previous = saveLegacyCheckout(true, "en");
    expect(await recoverableCheckoutRequestId(payload(false))).toBe(previous);
    expect(await recoverableCheckoutRequestId(payload(true))).toBeNull();
  });
});

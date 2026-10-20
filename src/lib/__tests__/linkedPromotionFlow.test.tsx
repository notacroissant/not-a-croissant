// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { t } from "../i18n";
import { publicStoreConfig } from "../storeConfig";
import CheckoutPage from "@/app/app/checkout/page";
import { clearPromotionLink, getPromotionLink, selectPromotionLink } from "../promotionLinkClient";
const m = vi.hoisted(() => ({
  id: "member-a" as string | null, qty: 1, authLoading: false,
  push: vi.fn(), clear: vi.fn(),
  validate: vi.fn(async (code: string, _id: string | null): Promise<Record<string, unknown>> => ({ valid: true, code, type: "fixed", value: 500, discountCents: 500, gifts: [] })),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/checkout", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: m.push }) }));
vi.mock("next/dynamic", () => ({ default: () => ({ totalCents }: { totalCents: number }) => createElement("div", { "data-payment-total": totalCents }, "Payment") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({
  user: m.id ? { uid: m.id, emailVerified: true } : null,
  profile: m.id ? { uid: m.id, name: "Member", phone: "2125551234" } : null,
  loading: m.authLoading, isGuest: false,
  getToken: async () => m.id ? `token-${m.id}` : null, beginGuest: async () => "guest-token",
}) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: "en", t: (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t("en", key, vars) }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({
  lines: [{ productId: "cf", name: "Clásicas", unit: "dozen", qty: m.qty, lineTotalCents: m.qty * 3000 }], totalCents: m.qty * 3000, hasItems: m.qty > 0, clear: m.clear,
  catalog: [{ id: "cf", nameEn: "Classic", nameEs: "Clásicas", dozenFactor: 1, unit: "dozen", priceCents: 3000 }],
  preferredDate: "2099-09-19", setPreferredDate: vi.fn(), fulfillment: "pickup", setFulfillment: vi.fn(), timeSlot: "morning", setTimeSlot: vi.fn(),
}) }));
vi.mock("@/lib/maps", () => ({ mapsEnabled: () => false, ensureMaps: async () => { throw new Error("unused"); } }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ ...publicStoreConfig(), cardFeePct: 0, preordersOpen: true, loading: false, error: false }) }));
vi.mock("@/components/useAgenda", () => ({ useAgenda: () => ({ dias: [] }), avisoDeFecha: () => null, primerosLibres: () => [] }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ collection: (_db: unknown, name: string) => name, doc: (_db: unknown, ...parts: string[]) => parts.join("/"), query: (ref: unknown) => ref, where: vi.fn(), getDocs: async () => ({ forEach: () => {} }), updateDoc: async () => {} }));
vi.mock("@/components/ui/Animated", () => ({ default: ({ cents }: { cents: number }) => createElement("span", null, cents) }));
vi.mock("@/components/portal/QuickOrderProducts", () => ({ default: () => createElement("div", null, "Products") }));
vi.mock("@/components/portal/useZelleUpload", () => ({ useZelleUpload: () => vi.fn() }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  window.history.replaceState(null, "", "/app/checkout");
  vi.useFakeTimers(); vi.clearAllMocks(); sessionStorage.clear(); localStorage.clear(); clearPromotionLink();
  m.id = "member-a"; m.qty = 1; m.authLoading = false;
  m.validate.mockReset().mockImplementation(async code => ({ valid: true, code, type: "fixed", value: 500, discountCents: 500, gifts: [] }));
  vi.stubGlobal("crypto", { randomUUID, subtle: { digest: async (_algorithm: string, data: Uint8Array) => createHash("sha256").update(data).digest() } });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.startsWith("/api/coupons/validate?")) {
      const code = new URL(path, "https://www.notacroissant.com").searchParams.get("code")!;
      return new Response(JSON.stringify(await m.validate(code, m.id)));
    }
    if (path === "/api/orders") return new Response(JSON.stringify({ orderId: "linked-order", orderNum: "TEST-LINK", totalCents: m.qty * 3000 - 500, requiresPayment: true, clientSecret: "test-secret" }));
    throw new Error(`Unexpected request: ${path}`);
  }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); clearPromotionLink(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const render = async () => { await act(async () => root.render(createElement(CheckoutPage))); };
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(400); }); };
const submit = () => host.querySelector<HTMLButtonElement>("button.btn-terracotta")!;
const orders = () => vi.mocked(fetch).mock.calls.filter(call => call[0] === "/api/orders");
it("blocks full-price submission while the linked code validates, then submits the validated code", async () => {
  selectPromotionLink("MALVINAS"); await render(); expect(submit().disabled).toBe(true); expect(orders()).toHaveLength(0);
  await tick(); expect(m.validate).toHaveBeenCalledWith("MALVINAS", "member-a"); expect(submit().disabled).toBe(false);
  expect(host.textContent).toContain("Promotion applied");
  await act(async () => submit().click());
  const payload = JSON.parse(String(orders()[0][1]?.body)); expect(payload.couponCode).toBe("MALVINAS");
  expect(host.querySelector('[data-payment-total="2500"]')).not.toBeNull(); expect(getPromotionLink().code).toBeNull();
});
it("keeps an invalid promotion visible and requires explicit removal to continue", async () => {
  m.validate.mockResolvedValue({ valid: false, reason: "Ese cupón venció." });
  selectPromotionLink("EXPIRED"); await render(); await tick();
  expect(submit().disabled).toBe(true); expect(host.textContent).toContain("That code has expired."); expect(orders()).toHaveLength(0);
  await tick(); expect(m.validate).toHaveBeenCalledTimes(1);
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Remove promotion")!.click());
  expect(getPromotionLink().code).toBeNull(); expect(submit().disabled).toBe(false);
});
it("retains the code during sign-in and revalidates it for the account", async () => {
  m.id = null; m.validate.mockImplementation(async (code, id) => id ? { valid: true, code, type: "fixed", value: 500, discountCents: 500 } : { valid: false, reason: "Sign in to check this offer." });
  selectPromotionLink("MALVINAS"); await render(); await tick();
  expect(getPromotionLink().code).toBe("MALVINAS"); expect(host.querySelector('a[href="/login?next=%2Fapp%2Fcheckout"]')).not.toBeNull();
  m.id = "signed-in"; await render(); await tick();
  expect(m.validate).toHaveBeenLastCalledWith("MALVINAS", "signed-in"); expect(submit().disabled).toBe(false);
});
it("invalidates and rechecks the discount after cart and account changes", async () => {
  selectPromotionLink("MALVINAS"); await render(); await tick();
  m.qty = 2; await render(); expect(submit().disabled).toBe(true); await tick(); expect(submit().disabled).toBe(false);
  m.validate.mockResolvedValueOnce({ valid: false, reason: "Ya utilizaste las veces disponibles de esta promoción." }); m.id = "member-b";
  await render(); expect(submit().disabled).toBe(true); await tick(); expect(submit().disabled).toBe(true); expect(host.textContent).toContain("You've reached the usage limit for this promotion.");
});
it("ignores an older validation after a different promotion link replaces it", async () => {
  let resolve!: (value: Record<string, unknown>) => void;
  m.validate.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  selectPromotionLink("MALVINAS"); await render(); await tick();
  await act(async () => selectPromotionLink("REDHOOK"));
  await act(async () => resolve({ valid: true, code: "MALVINAS", type: "fixed", value: 500, discountCents: 500 }));
  expect(submit().disabled).toBe(true); await tick();
  expect(m.validate).toHaveBeenLastCalledWith("REDHOOK", "member-a"); expect(host.textContent).toContain("REDHOOK · Promotion applied");
  expect(orders()).toHaveLength(0);
});

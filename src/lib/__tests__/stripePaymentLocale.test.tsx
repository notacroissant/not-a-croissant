// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t, type Locale, type MessageKey } from "../i18n";

const state = vi.hoisted(() => ({ locale: "es" as Locale, loadStripe: vi.fn() }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({
  locale: state.locale,
  t: (key: MessageKey, vars?: Record<string, string | number>) => t(state.locale, key, vars),
}) }));
vi.mock("@/lib/stripe-client", () => ({ getStripe: () => state.loadStripe() }));
import StripePayment from "@/components/portal/StripePayment";

// Keep React Stripe's real Elements and PaymentElement wrappers. Only the SDK
// boundary is simulated, so this catches a remount/reset when locale changes.
const element = {
  mount: vi.fn((node: HTMLElement) => { const field = document.createElement("input"); field.dataset.testPayment = "true"; node.append(field); }),
  destroy: vi.fn(), update: vi.fn(), on: vi.fn<(event: string, callback: (...args: any[]) => void) => void>(), off: vi.fn(),
};
const elements = { create: vi.fn(() => element), update: vi.fn(), submit: vi.fn() };
const stripe = {
  elements: vi.fn(() => elements), confirmPayment: vi.fn(),
  createToken: vi.fn(), createPaymentMethod: vi.fn(), confirmCardPayment: vi.fn(),
};
const onSuccess = vi.fn();
const props = { clientSecret: "pi_local_secret_test", totalCents: 3090, returnUrl: "https://example.test/app/confirm?order=local-order", onSuccess };
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.clearAllMocks(); state.locale = "es";
  state.loadStripe.mockReturnValue(Promise.resolve(stripe));
  elements.submit.mockResolvedValue({}); stripe.confirmPayment.mockResolvedValue({});
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(locale: Locale) {
  state.locale = locale;
  await act(async () => root.render(<StripePayment {...props} />));
}
async function submit() {
  await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}
const button = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;

describe("Stripe language follows the checkout", () => {
  it("collapses alternative payment only when a wallet is available and preserves mounted fields", async () => {
    await render("en");
    const ready = element.on.mock.calls.find(([event]) => event === "ready")![1];
    await act(async () => ready({ availablePaymentMethods: { applePay: true } }));
    const toggle = host.querySelector<HTMLButtonElement>('button[aria-controls]')!;
    const panel = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(panel.hidden).toBe(true);
    expect(host.textContent).toContain("Total due");
    await act(async () => toggle.click());
    expect(panel.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await act(async () => toggle.click());
    expect(panel.hidden).toBe(true);
    expect(element.destroy).not.toHaveBeenCalled();
    await act(async () => ready({ availablePaymentMethods: null }));
    expect(panel.hidden).toBe(false);
    expect(host.querySelector('button[aria-controls]')).toBeNull();
  });

  it("mounts native wallets without duplicating them inside the card form", async () => {
    await render("en");
    expect(elements.create).toHaveBeenCalledWith("expressCheckout", expect.objectContaining({ buttonHeight: 48 }));
    expect(elements.create).toHaveBeenCalledWith("payment", expect.objectContaining({ wallets: { applePay: "never", googlePay: "never" } }));
  });

  it("confirms a wallet using the existing intent and prevents concurrent card submission", async () => {
    let finish!: (value: object) => void;
    elements.submit.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await render("en");
    const confirm = element.on.mock.calls.find(([event]) => event === "confirm")![1];
    await act(async () => { confirm({}); confirm({}); });
    await submit();
    expect(elements.submit).toHaveBeenCalledTimes(1);
    await act(async () => finish({}));
    expect(stripe.confirmPayment).toHaveBeenCalledExactlyOnceWith({ elements, confirmParams: { return_url: props.returnUrl }, redirect: "if_required" });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("recovers from network exceptions without leaving payment disabled", async () => {
    elements.submit.mockRejectedValueOnce(new Error("offline"));
    await render("en"); await submit();
    expect(button().disabled).toBe(false);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("The payment could not be completed.");
    await submit();
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it.each(["es", "en"] as const)("sets the SDK locale and merchant payment text in %s", async locale => {
    await render(locale);
    expect(stripe.elements).toHaveBeenCalledWith(expect.objectContaining({ clientSecret: props.clientSecret, locale }));
    expect(button().textContent).toBe(locale === "es" ? "Pagar $30.90" : "Pay $30.90");
    expect(host.textContent).toContain(locale === "es" ? "Pago seguro con Stripe" : "Secure payment with Stripe");
    expect(stripe.confirmPayment).not.toHaveBeenCalled();
  });

  it("updates the SDK locale without recreating the payment, fields, amount or secret", async () => {
    await render("es");
    const field = host.querySelector<HTMLInputElement>("[data-test-payment]")!;
    field.value = "unfinished field";
    await render("en");
    expect(elements.update).toHaveBeenLastCalledWith({ locale: "en" });
    expect(stripe.elements).toHaveBeenCalledTimes(1);
    expect(element.mount).toHaveBeenCalledTimes(2);
    expect(element.destroy).not.toHaveBeenCalled();
    expect(host.querySelector("[data-test-payment]")).toBe(field);
    expect(field.value).toBe("unfinished field");
    expect(button().textContent).toBe("Pay $30.90");
    expect(stripe.confirmPayment).not.toHaveBeenCalled();
  });

  it.each(["es", "en"] as const)("localizes busy and missing-message validation errors in %s", async locale => {
    let finish!: (value: { error: object }) => void;
    elements.submit.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await render(locale);
    await submit();
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe(locale === "es" ? "Procesando…" : "Processing…");
    await act(async () => finish({ error: {} }));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(locale === "es" ? "Revisa los datos de pago." : "Review your payment details.");
    expect(button().disabled).toBe(false);
    expect(stripe.confirmPayment).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("translates the fallback confirmation error when language changes, without submitting again", async () => {
    stripe.confirmPayment.mockResolvedValueOnce({ error: {} });
    await render("es"); await submit();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("El pago no se pudo completar.");
    await render("en");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("The payment could not be completed.");
    expect(stripe.confirmPayment).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(button().disabled).toBe(false);
  });

  it("preserves the localized error returned by the payment provider", async () => {
    stripe.confirmPayment.mockResolvedValueOnce({ error: { message: "Your card was declined." } });
    await render("en"); await submit();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Your card was declined.");
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("keeps the successful payment contract and return URL unchanged", async () => {
    await render("en"); await submit();
    expect(elements.submit).toHaveBeenCalledTimes(1);
    expect(stripe.confirmPayment).toHaveBeenCalledExactlyOnceWith({
      elements, confirmParams: { return_url: props.returnUrl }, redirect: "if_required",
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});

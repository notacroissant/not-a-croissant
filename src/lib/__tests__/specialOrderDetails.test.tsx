// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SpecialOrderDetails from "@/components/SpecialOrderDetails";
import { t, type Locale } from "../i18n";

const store = vi.hoisted(() => ({ read: vi.fn(), preordersOpen: true, loading: false, error: false }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => { store.read(); return store; } }));

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // No request from these UI tests may reach an external service.
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network request"); }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(locale: Locale = "en") {
  await act(async () => root.render(createElement(SpecialOrderDetails, {
    label: locale === "es" ? "Pedidos especiales" : "Special orders",
    text: { locale, overrides: {} }, menu: ["Classic", "Dulce de leche"],
  })));
}
async function toggle(open: boolean) {
  await act(async () => {
    const details = host.querySelector("details")!;
    details.open = open;
    details.dispatchEvent(new Event("toggle"));
  });
}
async function fill(selector: string, value: string, index = 0) {
  const input = host.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector)[index];
  expect(input).not.toBeNull();
  await act(async () => {
    const prototype = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

it("does not mount the form or run its store hooks before the disclosure is opened", async () => {
  await render();
  expect(host.querySelector("details")?.open).toBe(false);
  expect(host.querySelector("summary")?.textContent).toBe("Special orders");
  expect(host.querySelector("form")).toBeNull();
  expect(store.read).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it.each<Locale>(["es", "en"])("keeps the real %s form and its complete draft across repeated close/reopen cycles", async locale => {
  await render(locale); await toggle(true);
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(host.querySelector("form")).not.toBeNull();
  const form = host.querySelector("form");
  await fill('input[autocomplete="name"]', "QA draft");
  await fill('input[type="email"]', "qa@example.test");
  await fill('input[type="tel"]', "2125550100");
  await fill('input[type="date"]', "2030-12-20");
  await fill("select", "Dulce de leche");
  await fill("textarea", "Keep this draft; do not send.");
  const delivery = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Delivery"))!;
  await act(async () => delivery.click());
  const addProduct = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === t(locale, "preorder.addProduct"))!;
  expect(addProduct).toBeTruthy();
  await act(async () => addProduct.click());
  await fill("select", "Classic", 1);
  const values = () => [...host.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input,select,textarea")].map(el => el.value);
  const draft = values();
  for (let cycle = 0; cycle < 2; cycle++) {
    await toggle(false);
    expect(host.querySelector("details")?.open).toBe(false);
    expect(host.querySelector("form")).toBe(form);
    await toggle(true);
    expect(host.querySelector("form")).toBe(form);
    expect(values()).toEqual(draft);
    expect(host.querySelectorAll("select")).toHaveLength(2);
    expect(delivery.getAttribute("aria-pressed")).toBe("true");
  }
  expect(fetch).not.toHaveBeenCalled();
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CateringInquiry from "@/components/CateringInquiry";
import PreorderForm from "@/components/PreorderForm";
import type { Locale } from "../i18n";

const store = vi.hoisted(() => ({ preordersOpen: true, loading: false, error: false }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => store }));

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  Object.assign(store, { preordersOpen: true, loading: false, error: false });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-05T03:59:59.999Z"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }))));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove(); vi.useRealTimers(); vi.unstubAllGlobals();
});
async function fill(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
  await act(async () => {
    const prototype = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
async function ready(locale: Locale = "es") {
  await act(async () => root.render(createElement(PreorderForm, { text: { locale, overrides: {} }, menu: ["Clásicas"], specialInquiry: true })));
  await fill('input[autocomplete="name"]', "Cliente de prueba");
  await fill('input[type="email"]', "preview@example.com");
  await fill("select", "Clásicas");
  await fill('input[type="date"]', "2026-10-06");
}
async function submit() {
  await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}

it("keeps contact details when switching between event and wholesale inquiries", async () => {
  await act(async () => root.render(createElement(CateringInquiry, { text: { locale: "es", overrides: {} }, menu: ["Clásicas"] })));
  const [cafe, event] = host.querySelectorAll<HTMLAnchorElement>('a[href="#inquiry"]');
  await act(async () => event.click());
  expect(host.querySelector("#inquiry form h3")?.textContent).toContain("eventos");
  await fill('input[autocomplete="name"]', "Cliente de prueba");
  await fill('input[type="email"]', "preview@example.com");
  await fill("select", "Clásicas");
  await fill('input[type="date"]', "2026-10-06");
  await act(async () => cafe.click());
  expect(host.querySelector("#inquiry form h3")?.textContent).toContain("cafeterías");
  expect(host.querySelector("textarea")?.placeholder).toContain("docenas por semana");
  expect(fetch).not.toHaveBeenCalled();
  await submit();
  const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  expect(body).toMatchObject({ name: "Cliente de prueba", product: "Clásicas", email: "preview@example.com" });
  expect(body.notes).toContain("cafeterías");
});

it.each<Locale>(["es", "en"])("rechecks %s inquiry submission after a missed cutoff, and accepts an explicitly corrected date", async locale => {
  await ready(locale);
  const button = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(button().disabled).toBe(false);
  // A suspended browser may deliver the submit event before its overdue timeout.
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')!.min).toBe("2026-10-06");
  await submit();
  expect(fetch).not.toHaveBeenCalled();
  const date = host.querySelector<HTMLInputElement>('input[type="date"]')!;
  expect(date.min).toBe("2026-10-07");
  expect(date.value).toBe("2026-10-06");
  expect(button().disabled).toBe(true);
  expect(host.querySelector('[role="alert"]')!.textContent).toContain("2026-10-07");
  expect(host.textContent).not.toContain("00:00");
  await fill('input[type="date"]', "2026-10-07");
  expect(button().disabled).toBe(false);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await submit();
  expect(fetch).toHaveBeenCalledTimes(1);
  const request = vi.mocked(fetch).mock.calls[0];
  expect(request[0]).toBe("/api/preorder");
  expect(JSON.parse(String(request[1]?.body)).date).toBe("2026-10-07");
});

it("updates an open inquiry at the cutoff before another user action", async () => {
  await ready();
  await act(async () => { await vi.advanceTimersByTimeAsync(2); });
  const date = host.querySelector<HTMLInputElement>('input[type="date"]')!;
  expect(date.min).toBe("2026-10-07");
  expect(date.value).toBe("2026-10-06");
  expect(date.getAttribute("aria-invalid")).toBe("true");
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
});


it("does not announce closed preorders while configuration is loading or unavailable", async () => {
  Object.assign(store, { preordersOpen: false, loading: true });
  const show = () => root.render(createElement(PreorderForm, { text: { locale: "en", overrides: {} }, menu: ["Clásicas"] }));
  await act(async () => show());
  expect(host.textContent).toContain("Checking ordering information"); expect(host.textContent).not.toContain("closed");
  Object.assign(store, { loading: false, error: true }); await act(async () => show());
  expect(host.querySelector("button")?.textContent).toBe("Try again"); expect(host.textContent).not.toContain("closed");
  Object.assign(store, { error: false }); await act(async () => show());
  expect(host.textContent?.toLowerCase()).toContain("closed");
});

// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import OrderWhatsAppButton, { OrderSupport } from "@/components/portal/OrderWhatsAppButton";
import Faq from "@/components/Faq";
import { orderWhatsappLink } from "../whatsapp";
const state = vi.hoisted(() => ({ locale: "en" }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => state }));
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it("opens the business number with only the public order reference and an editable message", async () => {
  state.locale = "en";
  await act(async () => root.render(createElement(OrderWhatsAppButton, { orderNum: "NAC-42" })));
  const anchor = host.querySelector("a")!;
  const url = new URL(anchor.href);
  expect(url.origin).toBe("https://wa.me");
  expect(url.pathname).toBe("/19144547959");
  expect(url.searchParams.get("text")).toBe("Hi NOT! I have a question about my order NAC-42.");
  expect(anchor.rel).toContain("noreferrer");
  expect(anchor.getAttribute("aria-label")).toContain("NAC-42");
  expect(host.textContent).toContain("Review it and tap send");
  expect(host.textContent).toContain("+1 (914) 454-7959");
  expect(host.querySelector<HTMLAnchorElement>('a[href^="mailto:"]')?.href).toContain("NAC-42");
});
it.each(["es", "en"] as const)("offers help with an order directly in the %s FAQ without sharing the page URL", async locale => {
  window.history.replaceState({}, "", "/?lang=" + locale + "#private-link");
  await act(async () => root.render(createElement(Faq, { text: { locale, overrides: {} } })));
  const item = [...host.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find(b => /cancel/i.test(b.textContent || ""));
  expect(item).toBeTruthy();
  await act(async () => item!.click());
  const answer = document.getElementById(item!.getAttribute("aria-controls")!)!;
  const anchor = answer.querySelector<HTMLAnchorElement>('a[href^="https://wa.me/"]')!;
  expect(anchor.href).toContain("wa.me/19144547959");
  expect(anchor.href).not.toContain("private-link");
  expect(anchor.rel).toContain("noreferrer");
  expect(new URL(anchor.href).searchParams.get("text")).toContain(locale === "es" ? "ayuda" : "help");
  expect(answer.querySelector('a[href^="mailto:orders@notacroissant.com"]')).toBeTruthy();
  expect(answer.querySelector('a[href^="/refunds"]')).toBeTruthy();
});
it("copies just the business number and offers manual selection when denied", async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Denied"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await act(async () => root.render(createElement(OrderSupport, { locale: "es", orderNum: "NAC-123" })));
  await act(async () => host.querySelector("button")!.click());
  expect(writeText).toHaveBeenCalledWith("+19144547959");
  expect(host.textContent).toContain("Número copiado");
  await act(async () => host.querySelector("button")!.click());
  expect(host.querySelector('[role="status"]')?.textContent).toContain("+1 (914) 454-7959");
});
it("uses Spanish and encodes special reference characters without adding URL parameters", async () => {
  state.locale = "es";
  await act(async () => root.render(createElement(OrderWhatsAppButton, { orderNum: "NAC-42", dark: true })));
  expect(host.textContent).toContain("Hablar con NOT");
  const url = new URL(orderWhatsappLink("NAC-42 & a=b", "es"));
  expect([...url.searchParams.keys()]).toEqual(["text"]);
  expect(url.searchParams.get("text")).toContain("NAC-42 & a=b");
});

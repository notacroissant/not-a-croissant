// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import OrderWhatsAppButton from "@/components/portal/OrderWhatsAppButton";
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
});
it("uses Spanish and encodes special reference characters without adding URL parameters", async () => {
  state.locale = "es";
  await act(async () => root.render(createElement(OrderWhatsAppButton, { orderNum: "NAC-42", dark: true })));
  expect(host.textContent).toContain("Hablar con NOT");
  const url = new URL(orderWhatsappLink("NAC-42 & a=b", "es"));
  expect([...url.searchParams.keys()]).toEqual(["text"]);
  expect(url.searchParams.get("text")).toContain("NAC-42 & a=b");
});

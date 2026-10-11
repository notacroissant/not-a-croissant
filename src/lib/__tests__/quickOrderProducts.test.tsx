// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import QuickOrderProducts from "@/components/portal/QuickOrderProducts";
import { CartProvider, useCart } from "@/context/CartContext";

const state = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  locale: "es" as "es" | "en",
}));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: state.locale }) }));
vi.mock("firebase/firestore", () => ({
  collection: () => "products",
  onSnapshot: (_ref: unknown, next: (snapshot: unknown) => void) => {
    next({ empty: false, forEach: (visit: (doc: unknown) => void) => {
      for (const [id, data] of Object.entries(state.docs)) visit({ id, data: () => data });
    } });
    return () => {};
  },
}));

let host: HTMLDivElement, root: Root, cart: ReturnType<typeof useCart>;
function Order() { cart = useCart(); return <QuickOrderProducts />; }
async function render() { await act(async () => root.render(<CartProvider><Order /></CartProvider>)); }
function button(label: string) { return host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!; }
async function click(label: string) { await act(async () => button(label).click()); }

beforeEach(() => {
  state.docs = { cf: { nameEs: "Clásicas", nameEn: "Classic", minQty: 0.5 } };
  state.locale = "es";
  localStorage.clear(); sessionStorage.clear();
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it.each(["es", "en"] as const)("lets a buyer select and reduce 18 classics in %s, using the real cart", async locale => {
  state.locale = locale;
  await render();
  const add = locale === "en" ? "Add Classic" : "Añadir Clásicas";
  for (let i = 0; i < 3; i++) await click(add);
  expect(cart.qty.cf).toBe(1.5);
  expect(cart.totalCents).toBe(4500);
  expect(host.textContent).toContain("18 medialunas");
  await click(locale === "en" ? "Remove Classic" : "Quitar Clásicas");
  expect(cart.qty.cf).toBe(1);
  expect(cart.totalCents).toBe(3000);
});

it("prices the last half dozen at its configured price", async () => {
  state.docs.cf.halfDozenPriceCents = 1700;
  await render();
  for (let i = 0; i < 3; i++) await click("Añadir Clásicas");
  expect(cart.qty.cf).toBe(1.5);
  expect(cart.totalCents).toBe(4700);
  expect(host.textContent).toContain("$47.00");
});

it.each([1, 1.5, 2])("adds the configured minimum of %s dozen and can remove it again", async minQty => {
  state.docs.cf.minQty = minQty;
  await render();
  await click("Añadir Clásicas");
  expect(cart.qty.cf).toBe(minQty);
  await click("Quitar Clásicas");
  expect(cart.qty.cf).toBe(0);
  expect(button("Quitar Clásicas").disabled).toBe(true);
});

it("offers whole dozens when there is no half-dozen price", async () => {
  state.docs.cf.halfDozenPriceCents = null;
  await render();
  const classic = button("Añadir Clásicas").closest("article")!;
  expect(classic.textContent).not.toContain("Por media docena");
  await click("Añadir Clásicas"); expect(cart.qty.cf).toBe(1);
  await click("Añadir Clásicas"); expect(cart.qty.cf).toBe(2);
  await click("Quitar Clásicas"); expect(cart.qty.cf).toBe(1);
});

it("can select the last half dozen in stock without exceeding stock", async () => {
  state.docs.cf.stock = 2;
  localStorage.setItem("nac_cart_v1", JSON.stringify({ cf: 1.5 }));
  await render();
  await click("Añadir Clásicas");
  expect(cart.qty.cf).toBe(2);
  expect(button("Añadir Clásicas").disabled).toBe(true);
  await click("Quitar Clásicas");
  expect(cart.qty.cf).toBe(1.5);
  expect(button("Añadir Clásicas").disabled).toBe(false);
});

it("does not offer an amount that the real cart would round above stock", async () => {
  state.docs.cf.minQty = 2;
  state.docs.cf.stock = 1;
  await render();
  expect(button("Añadir Clásicas").disabled).toBe(true);
  await click("Añadir Clásicas");
  expect(cart.qty.cf).toBe(0);
});

it("adds pastry cream at its minimum and removes it in one action", async () => {
  await render();
  await click("Añadir Rellenas crema pastelera");
  expect(cart.qty.cp).toBe(3);
  expect(cart.totalCents).toBe(1425);
  await click("Quitar Rellenas crema pastelera");
  expect(cart.qty.cp).toBe(0);
});

it("keeps the per-dozen deal for filled medialunas", async () => {
  await render();
  for (let i = 0; i < 12; i++) await click("Añadir Rellenas dulce de leche");
  expect(cart.qty.dl).toBe(12);
  expect(cart.totalCents).toBe(5000);
});

it("can reduce a larger quantity restored from the main shop by one half dozen", async () => {
  localStorage.setItem("nac_cart_v1", JSON.stringify({ cf: 7.5 }));
  await render();
  await click("Quitar Clásicas");
  expect(cart.qty.cf).toBe(7);
  expect(cart.totalCents).toBe(21000);
});

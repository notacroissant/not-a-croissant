// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CartProvider, useCart } from "@/context/CartContext";
import { checkoutCartIdentity, consumeCheckoutOrder, rememberCheckoutOrder } from "../checkoutCart";

vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ collection: () => "products", onSnapshot: (_ref: unknown, next: (v: unknown) => void) => { next({ empty: true, forEach: () => {} }); return () => {}; } }));
let host: HTMLDivElement, root: Root, cart: ReturnType<typeof useCart>;
function Basket() { cart = useCart(); return <output>{cart.count}</output>; }
const render = async () => { await act(async () => root.render(<CartProvider><Basket /></CartProvider>)); };
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  localStorage.setItem("nac_cart_v1", JSON.stringify({ cf: 1 }));
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("persists a checkout identity across a reload and consumes it only once for its order", async () => {
  await render();
  const lines = [...cart.lines]; rememberCheckoutOrder("new-order", checkoutCartIdentity(lines));
  await act(async () => root.unmount()); root = createRoot(host); await render();
  expect(consumeCheckoutOrder("old-order", cart.lines, lines)).toBe(false);
  expect(consumeCheckoutOrder("new-order", cart.lines, lines)).toBe(true);
  expect(consumeCheckoutOrder("new-order", cart.lines, lines)).toBe(false);
});

it.each(["quantity", "repeat", "clear", "date", "slot", "fulfillment"])("invalidates the old checkout after a %s action, even if the resulting products are identical", async action => {
  await render();
  const original = [...cart.lines]; rememberCheckoutOrder("old-order", checkoutCartIdentity(original));
  if (action === "quantity") { await act(async () => cart.setQty("cf", 2)); await act(async () => cart.setQty("cf", 1)); }
  if (action === "repeat") await act(async () => cart.setCart({ cf: 1 }));
  if (action === "clear") { await act(async () => cart.clear()); await act(async () => cart.setQty("cf", 1)); }
  if (action === "date") await act(async () => cart.setPreferredDate("2099-01-01"));
  if (action === "slot") await act(async () => cart.setTimeSlot("morning"));
  if (action === "fulfillment") await act(async () => cart.setFulfillment("delivery"));
  expect(cart.lines).toEqual(original);
  expect(consumeCheckoutOrder("old-order", cart.lines, original)).toBe(false);
});

it("does not let a late order response claim a cart rebuilt while the request was running", async () => {
  await render(); const old = checkoutCartIdentity(cart.lines);
  await act(async () => cart.setCart({ cf: 1 }));
  rememberCheckoutOrder("old-order", old);
  expect(consumeCheckoutOrder("old-order", cart.lines, cart.lines)).toBe(false);
});

it("keeps the basket if the stored marker or returned order items are invalid", async () => {
  await render(); rememberCheckoutOrder("new-order", checkoutCartIdentity(cart.lines));
  expect(consumeCheckoutOrder("new-order", cart.lines, undefined)).toBe(false);
  expect(consumeCheckoutOrder("new-order", cart.lines, [{ productId: "cf", qty: 2 }])).toBe(false);
  expect(consumeCheckoutOrder("new-order", cart.lines, cart.lines)).toBe(true);
  sessionStorage.setItem("nac_checkout_cart_v1", "invalid json");
  expect(consumeCheckoutOrder("new-order", cart.lines, cart.lines)).toBe(false);
});

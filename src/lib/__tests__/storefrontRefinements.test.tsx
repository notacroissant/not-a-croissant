// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Product } from "@/lib/types";
import { selectedProductId, productOrderHref } from "@/lib/productSelection";
import { canonicalUrl, productDescription, productJsonLd } from "@/lib/seo";
const state = vi.hoisted(() => ({ catalog: [] as Product[], qty: {} as Record<string, number>, locale: "en", loading: false, error: false, preordersOpen: true, setQty: vi.fn(), replace: vi.fn() }));
vi.mock("@/context/CartContext", () => ({ useCart: () => state }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => state }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => state }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: state.replace }) }));
import FocusedProduct from "@/components/FocusedProduct";
const cream: Product = { id: "cp", slug: "rellenas-crema-pastelera", emoji: "", nameEn: "Pastry cream filled", nameEs: "Rellenas crema pastelera", sub: "", unit: "unit", priceCents: 475, dozenPriceCents: 5000, dozenFactor: 1 / 12, minQty: 3, active: true, sortOrder: 4 };
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  state.catalog = [{ ...cream }]; state.qty = {}; state.locale = "en"; state.loading = false; state.error = false; state.preordersOpen = true;
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(id: string | null = "cp") { await act(async () => root.render(createElement(FocusedProduct, { productId: id }))); }
async function add() { const button = host.querySelector<HTMLButtonElement>(".btn")!; expect(button).toBeTruthy(); await act(async () => button.click()); }
it("preserves product and language while keeping the canonical shop URL clean", () => {
  expect(productOrderHref("cp", "es")).toBe("/app?lang=es&product=cp");
  expect(canonicalUrl(productOrderHref("cp", "es"), "es")).toBe("https://www.notacroissant.com/app?lang=es");
  for (const input of [null, ["cp", "dl"], "../cp", "", "x".repeat(129)]) expect(selectedProductId(input)).toBeNull();
});
it("shows the selected variety without silently adding it and uses its real minimum", async () => {
  await render(); expect(host.textContent).toContain("Pastry cream filled"); expect(state.setQty).not.toHaveBeenCalled();
  await add(); expect(state.setQty).toHaveBeenCalledExactlyOnceWith("cp", 3);
});
it("leaves an existing cart untouched on reload and shows review instead of adding again", async () => {
  state.qty = { cp: 6, cf: 1 }; await render(); await render();
  expect(host.textContent).toContain("Already in your order"); expect(host.textContent).toContain("Review my order"); expect(state.setQty).not.toHaveBeenCalled();
});
it.each([null, "missing", "../cp"])("ignores an absent or unknown product (%s)", async id => {
  await render(id); expect(host.textContent).toBe(""); expect(state.setQty).not.toHaveBeenCalled();
});
it("does not expose an inactive variety", async () => {
  state.catalog[0].active = false; await render(); expect(host.textContent).toBe("");
});
it.each([0, 2])("blocks an order below the product's available stock (%s)", async stock => {
  state.catalog[0].stock = stock; await render(); expect(host.querySelector<HTMLButtonElement>(".btn")?.disabled).toBe(true);
  await add(); expect(state.setQty).not.toHaveBeenCalled();
});
it.each(["loading", "error", "closed"])("does not allow adding while store is %s", async flag => {
  state.loading = flag === "loading"; state.error = flag === "error"; state.preordersOpen = flag !== "closed";
  await render(); await add(); expect(state.setQty).not.toHaveBeenCalled();
});
it("uses the selected language and retains the cart rules", async () => {
  state.locale = "es"; await render(); expect(host.textContent).toContain("LA QUE TE GUSTÓ"); expect(host.textContent).toContain("Rellenas crema pastelera");
  await add(); expect(state.setQty).toHaveBeenCalledWith("cp", 3);
});
it("removes only product context, not language, promotion or campaign parameters", async () => {
  window.history.replaceState({}, "", "/app?product=cp&lang=es&promo=TEAM5&utm_source=test#shop-products");
  await render(); await act(async () => host.querySelector<HTMLButtonElement>(".focused-product-dismiss")!.click());
  expect(state.replace).toHaveBeenCalledWith("/app?lang=es&promo=TEAM5&utm_source=test#shop-products", { scroll: false });
  expect(state.setQty).not.toHaveBeenCalled();
  window.history.replaceState({}, "", "/");
});
it("supplies specific bilingual copy without inventing allergy or preservation claims", () => {
  expect(productDescription(cream, "en")).toContain("pastry cream filling");
  expect(productDescription(cream, "es")).toContain("crema pastelera");
  expect(productJsonLd(cream, "en").description).toBe(productDescription(cream, "en"));
  expect(productJsonLd({ ...cream, imageUrl: undefined }, "en")).not.toHaveProperty("image");
  expect(productDescription({ ...cream, slug: "new-product", nameEn: "New variety" }, "en")).toContain("New variety");
});

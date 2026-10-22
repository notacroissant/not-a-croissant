// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useProductEditor } from "@/components/admin/catalog/useProductEditor";
import { ProductRow } from "@/components/admin/catalog/ProductRow";
import { CATALOG_BY_ID } from "../catalog";
import type { Product } from "../types";

const uploads = vi.hoisted(() => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/uploadImage", () => uploads);
let host: HTMLDivElement,
  root: Root,
  editor: ReturnType<typeof useProductEditor>;
const actions = {
  save: vi.fn(async (_patch: Record<string, unknown>) => true),
  remove: vi.fn(async (_id: string) => true),
  saveConfig: vi.fn(async (_patch: Record<string, unknown>) => true),
};
const product = (): Product => ({
  ...CATALOG_BY_ID.cf,
  stock: 12,
  minQty: 0.5,
});
function Probe({ value = product() }: { value?: Product }) {
  editor = useProductEditor(value, actions);
  return null;
}
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  actions.save.mockClear();
  actions.remove.mockClear();
  uploads.uploadImage.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("preserves price units, optional pricing, fractional minimums and the English name fallback", async () => {
  await act(async () => root.render(<Probe />));
  await act(async () => {
    editor.setDollars("32.50");
    editor.setHdStr("17");
    editor.setWsStr("20");
    editor.setMinStr("½");
    editor.setNameEs("  Clásica  ");
    editor.setNameEn("");
  });
  await act(async () => editor.save());
  expect(actions.save).toHaveBeenCalledWith(
    expect.objectContaining({
      id: "cf",
      priceCents: 3250,
      halfDozenPriceCents: 1700,
      wholesalePriceCents: 2000,
      minQty: 0.5,
      nameEs: "Clásica",
      nameEn: "Clásica",
    }),
  );
  expect(actions.save.mock.calls[0][0]).not.toHaveProperty("stock");
});

it("distinguishes unlimited stock from sold-out and does not write unchanged stock", async () => {
  await act(async () => root.render(<Probe />));
  await act(async () => editor.setStockStr(""));
  await act(async () => editor.save());
  expect(actions.save).toHaveBeenLastCalledWith(
    expect.objectContaining({ stock: null }),
  );
  await act(async () => editor.setStockStr("0"));
  await act(async () => editor.save());
  expect(actions.save).toHaveBeenLastCalledWith(
    expect.objectContaining({ stock: 0 }),
  );
});

it.each(["price", "stock", "name", "minimum"])(
  "does not submit an invalid %s",
  async (field) => {
    await act(async () => root.render(<Probe />));
    await act(async () => {
      if (field === "price") editor.setDollars("no");
      if (field === "stock") editor.setStockStr("-1");
      if (field === "name") editor.setNameEs(" ");
      if (field === "minimum") editor.setMinStr("no");
    });
    await act(async () => editor.save());
    expect(actions.save).not.toHaveBeenCalled();
  },
);

it("clears legacy price text without changing prices", async () => {
  await act(async () =>
    root.render(<Probe value={{ ...product(), sub: "Old price" }} />),
  );
  await act(async () => editor.clearSub());
  expect(actions.save).toHaveBeenCalledWith({ id: "cf", sub: "" });
  expect(editor.sub).toBe("");
});

it("keeps image failures local and never removes a product without confirmation", async () => {
  uploads.uploadImage.mockRejectedValue(new Error("Upload failed"));
  vi.stubGlobal(
    "confirm",
    vi.fn(() => false),
  );
  await act(async () => root.render(<Probe />));
  await act(async () => {
    await editor.onImage(new File(["x"], "photo.jpg"));
    await editor.remove();
  });
  expect(editor.imgErr).toBe("Upload failed");
  expect(editor.imgBusy).toBe(false);
  expect(actions.save).not.toHaveBeenCalled();
  expect(actions.remove).not.toHaveBeenCalled();
});

it("keeps pricing and deletion controls hidden from editors", async () => {
  await act(async () =>
    root.render(
      <ProductRow
        product={product()}
        actions={actions}
        isCore={false}
        canPrice={false}
      />,
    ),
  );
  expect(
    host.querySelector('input[aria-label="Nombre del producto"]'),
  ).not.toBeNull();
  expect(host.textContent).not.toContain("Precio mayorista");
  expect(
    [...host.querySelectorAll("button")].some((b) =>
      b.textContent?.includes("Borrar"),
    ),
  ).toBe(false);
  await act(async () =>
    root.render(
      <ProductRow
        product={product()}
        actions={actions}
        isCore={false}
        canPrice
      />,
    ),
  );
  expect(
    [...host.querySelectorAll("button")].some((b) =>
      b.textContent?.includes("Borrar"),
    ),
  ).toBe(true);
});

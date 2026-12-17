// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CATALOG } from "../catalog";
import type { Order } from "../types";
import { NuevoPedidoForm } from "@/components/admin/ManualOrderForm";
import EditarPedido from "@/components/admin/EditarPedido";

const listen = vi.hoisted(() => vi.fn());
vi.mock("firebase/firestore", () => ({ collection: vi.fn(), onSnapshot: listen }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ catalog: CATALOG }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken: async () => "fixture" }) }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ deliveryFeeCents: 700, cardFeePct: 0 }) }));
vi.mock("@/components/admin/useZelleProofAdmin", () => ({ useZelleProofAdmin: () => ({ adjuntar: vi.fn() }) }));
vi.mock("@/components/admin/ShareOrderLink", () => ({ default: () => null }));
vi.mock("@/components/admin/DireccionAdmin", () => ({ default: () => null }));
vi.mock("@/components/admin/EmailHistory", () => ({ default: () => null }));
vi.mock("@/components/admin/PaymentDateField", () => ({ default: () => null }));
vi.mock("@/components/admin/ComprobanteZelle", () => ({ default: () => null }));
vi.mock("@/components/ui/Sheet", () => ({ default: ({ open, children, footer }: { open: boolean; children: React.ReactNode; footer: React.ReactNode }) =>
  open ? <div>{children}{footer}</div> : null }));

const draft = { id: "a".repeat(64), original: "Prueba", customerName: "QA", customerPhone: "", date: "2026-12-23",
  fulfillment: "pickup" as const, warnings: [], items: [
    { productId: "cz", name: "Congeladas", units: 12, qty: 1 }, { productId: "dl", name: "Rellenas", units: 14, qty: 14 },
  ] };
const snapshot = (fromCache = false) => ({
  empty: false, metadata: { fromCache, hasPendingWrites: false },
  forEach: (fn: (doc: unknown) => void) => {
    fn({ id: "cz", data: () => ({ priceCents: 3000, wholesalePriceCents: 2500, sub: "Precio público $30" }) });
    fn({ id: "dl", data: () => ({ wholesalePriceCents: 350, wholesaleDozenPriceCents: 3600 }) });
  },
});
let host: HTMLDivElement, root: Root;
const stop = vi.fn();
const button = (name: string) => [...host.querySelectorAll("button")].find(b => b.textContent === name)!;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  listen.mockReset().mockReturnValue(stop);
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });

it("switches a populated form to verified wholesale rates and back without losing quantities", async () => {
  const create = vi.fn(async () => null);
  await act(async () => root.render(<NuevoPedidoForm autoOpen={1} aiDraft={draft} onCreate={create} />));
  await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
  expect(listen).not.toHaveBeenCalled();
  expect(host.textContent).toContain("$89.50");
  await act(async () => button("Poner mayorista").click());
  await act(async () => listen.mock.calls[0][2](snapshot(true)));
  expect(button("Crear pedido").disabled).toBe(true);
  expect(host.textContent).not.toContain("$89.50");
  await act(async () => listen.mock.calls[0][2](snapshot()));
  expect(host.textContent).toContain("$25 / docena");
  expect(host.textContent).toContain("$3.50 / unidad · $36 / docena");
  expect(host.textContent).toContain("$68.00");
  expect(host.textContent).toContain("precio normal");
  await act(async () => button("Crear pedido").click());
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ wholesale: true, expectedItemsCents: 6800 }));
  await act(async () => button("Mayorista").click());
  expect(host.textContent).toContain("$89.50");
  expect(stop).toHaveBeenCalled();
});

it("keeps edits blocked on a failed read and uses the private catalog after retry", async () => {
  const order = { id: "test", wholesale: true, totalCents: 8950, items: draft.items, fulfillment: "pickup",
    paymentStatus: "pending", deliveryFeeCents: 0, cardFeeCents: 0 } as unknown as Order;
  const save = vi.fn(async () => null);
  await act(async () => root.render(<EditarPedido order={order} open embedded hideManagement onClose={vi.fn()}
    onSave={save} onPayment={vi.fn()} onStatus={vi.fn()} />));
  await act(async () => listen.mock.calls[0][3]());
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  expect(button("Guardar los cambios")).toBeUndefined();
  await act(async () => button("Reintentar").click());
  await act(async () => listen.mock.calls[1][2](snapshot()));
  expect(host.textContent).toContain("$68.00");
  await act(async () => button("Guardar los cambios").click());
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ expectedItemsCents: 6800 }));
});

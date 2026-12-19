// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AdminBar, { AdminSidebar } from "@/components/admin/AdminBar";
import PendingPayments, { ZelleVerifyCard } from "@/components/admin/PendingPayments";
import { NAV, MOBILE_NAV, navFor, type Section } from "../panelNav";
import type { Order } from "../types";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken: async () => null }) }));
vi.mock("@/components/admin/useZelleProofAdmin", () => ({ useZelleProofAdmin: () => ({ adjuntar: vi.fn(), quitar: vi.fn(), revisar: vi.fn() }) }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const button = (text: string) => Array.from(host.querySelectorAll("button")).find(b => b.textContent?.includes(text))!;

it("keeps the current section on repeat taps and opens other tasks without losing destinations", async () => {
  const onPick = vi.fn();
  await act(async () => { root.render(createElement(AdminBar<Section>, { nav: NAV, shortcuts: MOBILE_NAV, section: "pedidos", badgeOf: () => 0, onPick })); });
  await act(async () => button("Pedidos").click());
  expect(onPick).not.toHaveBeenCalled();
  expect(host.querySelectorAll('.admin-bar button')).toHaveLength(5);
  await act(async () => button("Entregas").click());
  expect(onPick).toHaveBeenCalledWith("entregas");
  await act(async () => button("Menú").click());
  const menu = (label:string) => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(b => b.textContent === label)!;
  await act(async () => menu("Tienda online").click());
  await act(async () => menu("Productos y precios").click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(onPick).toHaveBeenCalledWith("productos");
});

it("opens requests and calendar directly from the full menu and keeps editor boundaries", async () => {
  const onPick = vi.fn();
  const render = (editor: boolean) => root.render(createElement(AdminSidebar<Section>, { nav: navFor(editor), section: "pagos", badgeOf: () => 0, onPick }));
  await act(async () => render(false));
  await act(async () => button("Clientes").click());
  await act(async () => button("Consultas web").click());
  expect(onPick).toHaveBeenLastCalledWith("solicitudes");
  await act(async () => button("Operaciones").click());
  await act(async () => button("Calendario y apertura").click());
  expect(onPick).toHaveBeenLastCalledWith("disponibilidad");
  await act(async () => render(true));
  expect(host.textContent).not.toContain("Cobros pendientes");
  expect(host.textContent).not.toContain("Consultas web");
  expect(host.textContent).not.toContain("Calendario y apertura");
});

it("opens deep links and exposes a single current location", async () => {
  const onPick = vi.fn();
  await act(async () => root.render(createElement(AdminSidebar<Section>, { nav: NAV, section:"clientes", hash:"mayoristas", badgeOf:()=>0, onPick })));
  expect(host.querySelector('[aria-current="page"]')?.textContent).toBe("Mayoristas");
  await act(async () => button("Recompra").click());
  expect(onPick).toHaveBeenLastCalledWith("clientes","recompra");
  await act(async () => button("Comunicación").click());
  await act(async () => button("Automáticos e historial").click());
  expect(onPick).toHaveBeenLastCalledWith("email","automaticos");
});

it("does not treat an exact receipt as a confirmed payment and displays a failed confirmation", async () => {
  const order = { id: "one", orderNum: "TEST-1", customerName: "Example", customerEmail: "", totalCents: 3000, paymentMethod: "zelle", paymentStatus: "pending", zelleProofUrl: "https://example.com/test.jpg", zelleProofAmountCents: 3000, zelleProofCheck: "coincide", createdAt: Date.now() } as Order;
  const onVerify = vi.fn(async () => { throw new Error("El importe cambió. Revisa el pedido."); });
  await act(async () => { root.render(createElement(ZelleVerifyCard, { order, onVerify })); });
  expect(host.textContent).toContain("Pendiente de confirmar en el banco");
  expect(host.textContent).toContain("no demuestra que el dinero haya llegado");
  expect(host.textContent).toContain("Comprobación incompleta");
  expect(host.textContent).toContain("No des por válida la propina automática anterior");
  expect(button("Revisar el comprobante")).toBeTruthy();
  expect(onVerify).not.toHaveBeenCalled();
  const confirmation = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", confirmation);
  await act(async () => button("Confirmar ingreso en el banco").click());
  expect(onVerify).not.toHaveBeenCalled();
  expect(confirmation).toHaveBeenCalledWith(expect.stringContaining("avisos que requieren revisión"));
  await act(async () => button("Confirmar ingreso en el banco").click());
  expect(onVerify).toHaveBeenCalledOnce();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("El importe cambió");
  expect(button("Confirmar ingreso en el banco").disabled).toBe(false);
});


it("opens a payment workspace instead of confirming money from a queue", async () => {
  const order: Order = {
    id: "balance", orderNum: "NOT-2", userId: "manual", customerName: "Saldo pendiente", customerEmail: "", customerPhone: null,
    items: [], dozens: 0, totalCents: 3500, deliveryFeeCents: 0, balanceDueCents: 500, status: 4, paymentStatus: "paid", paymentMethod: "zelle", createdAt: 1,
    fulfillment: "pickup", pickupDate: null, confirmedDate: null, dateConfirmedAt: null, address: null,
    stripePaymentIntentId: null, zelleProofUrl: null, zelleMarkedSentAt: null, adminNote: null, cancelledAt: null, notes: null,
  };
  const onVerify = vi.fn(), onOpen = vi.fn();
  await act(async () => root.render(createElement(PendingPayments, { orders: [order], onVerify, onOpen })));
  expect(host.textContent).toContain("Por cobrar $5.00");
  await act(async () => (host.querySelector('[aria-label="Abrir pedido NOT-2 de Saldo pendiente"]') as HTMLButtonElement).click());
  expect(onOpen).toHaveBeenCalledWith(order);
  expect(onVerify).not.toHaveBeenCalled();
  expect(host.querySelector('button')?.textContent).not.toContain("Confirmar ingreso");
});

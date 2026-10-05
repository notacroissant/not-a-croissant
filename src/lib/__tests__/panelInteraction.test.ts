// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AdminBar, { AdminSidebar } from "@/components/admin/AdminBar";
import PendingPayments from "@/components/admin/PendingPayments";
import { NAV, navFor, type Section } from "../panelNav";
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

it("keeps the current subsection when its mobile group is tapped again", async () => {
  const onPick = vi.fn();
  await act(async () => { root.render(createElement(AdminBar<Section>, { nav: NAV, activeGroup: "pedidos", badgeOf: () => 0, onPick })); });
  await act(async () => button("Pedidos").click());
  expect(onPick).not.toHaveBeenCalled();
  expect(host.querySelectorAll('.admin-bar button')).toHaveLength(4);
  await act(async () => button("Más").click());
  const product = Array.from(document.body.querySelectorAll('[role="dialog"] button')).find(b => b.textContent === "Productos→") as HTMLButtonElement;
  await act(async () => product.click());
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
  await act(async () => button("Calendario y reparto").click());
  expect(onPick).toHaveBeenLastCalledWith("disponibilidad");
  await act(async () => render(true));
  expect(host.textContent).not.toContain("Cobros pendientes");
  expect(host.textContent).not.toContain("Consultas web");
  expect(host.textContent).not.toContain("Calendario y reparto");
});

it("does not treat an exact receipt as a confirmed payment and displays a failed confirmation", async () => {
  const order = { id: "one", orderNum: "TEST-1", customerName: "Example", customerEmail: "", totalCents: 3000, paymentMethod: "zelle", paymentStatus: "pending", zelleProofUrl: "https://example.com/test.jpg", zelleProofAmountCents: 3000, zelleProofCheck: "coincide", createdAt: Date.now() } as Order;
  const onVerify = vi.fn(async () => { throw new Error("El importe cambió. Revisa el pedido."); });
  await act(async () => { root.render(createElement(PendingPayments, { orders: [order], onVerify, onOpen: vi.fn() })); });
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

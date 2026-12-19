// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Order } from "../types";
vi.mock("@/components/admin/DailyBrief", () => ({ default: () => null }));
vi.mock("@/components/admin/BackupStatus", () => ({ default: () => null }));
vi.mock("@/components/portal/PushToggle", () => ({ default: () => null }));
vi.mock("@/components/admin/TodayProduction", () => ({ default: () => null }));
vi.mock("@/components/admin/useConfigTienda", () => ({ useConfigTienda: () => ({ abierta: true }) }));
import { HoyTab } from "@/components/admin/DashboardOverview";
import DeliveryQueue from "@/components/admin/DeliveryQueue";
import { dailySales } from "../dailySales";

const order = (id: string, patch: Partial<Order> = {}) => ({ id, orderNum: id, customerName: id, items: [], totalCents: 3000, paymentStatus: "paid", paymentMethod: "zelle", fulfillment: "pickup", confirmedDate: "2026-10-23", status: 1, createdAt: 1, ...patch }) as Order;
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const button = (text: string) => [...host.querySelectorAll("button")].find(b => b.textContent?.includes(text))!;
it("uses NY payment dates, excludes test orders and keeps consecutive weeks disjoint", () => {
  const now = Date.parse("2026-11-01T08:00:00Z");
  const at = (paidAt: number, extra: Partial<Order> = {}) => order("sale", { paidAt, ...extra });
  expect(dailySales([
    at(Date.parse("2026-11-01T03:59:59Z")), at(Date.parse("2026-11-01T04:00:00Z"), { tipCents: 100, refundedCents: 500 }),
    at(now - 7 * 86400000), at(now - 14 * 86400000), at(now + 1000),
    at(now, { adminNote: "pedido de prueba" }), at(now, { paymentStatus: "refunded" }),
    order("old"), order("pending", { paymentStatus: "pending" }),
    order("void", { paymentStatus: "pending", cancelledAt: now }),
  ], now)).toEqual({ day: 2600, month: 2600, lastSeven: 8600, priorSeven: 3000, undated: 1, due: 3000 });
});
it("prioritizes work, labels partial figures, suppresses unreliable comparisons and links to sales", async () => {
  const go = vi.fn();
  const props = { orders: [order("paid", { paidAt: Date.now() })], go, onOrdersView: vi.fn(), preorderCount: 0, whatsappUnread: 0 };
  const show = async (salesState: "complete" | "partial" | "unavailable") => {
    await act(async () => root.render(<HoyTab {...props} salesState={salesState} />));
  };
  await show("partial");
  expect(host.textContent).toMatch(/Por atender.*Vista parcial.*Hoy\$30/);
  expect(host.textContent).not.toContain("7 anteriores");
  expect(host.querySelector("a")?.getAttribute("href")).toMatch(/^\/app\/obrador\?date=\d{4}-\d{2}-\d{2}&view=production$/);
  await act(async () => button("Ver ventas").click());
  expect(go).toHaveBeenCalledWith("ventas");
  await show("complete");
  expect(host.textContent).toContain("7 anteriores");
  await show("unavailable");
  expect(host.querySelector('[aria-label="Resumen de cobros"]')).toBeNull();
});
it("routes priorities to the corresponding work area instead of stacking another workspace in Hoy", async () => {
  const go = vi.fn(), onOrdersView = vi.fn();
  const orders = [order("missing", { confirmedDate: null }), order("balance", { status: 4, balanceDueCents: 500 }), order("ready", { status: 2 })];
  await act(async () => root.render(<HoyTab orders={orders} go={go} onOrdersView={onOrdersView} preorderCount={2} whatsappUnread={3} />));
  expect(button("Revisar pedidos").textContent).toContain("1");
  expect(button("Revisar cobros").textContent).toContain("1");
  await act(async () => button("Revisar pedidos").click()); expect(onOrdersView).toHaveBeenCalledWith("coordinate");
  for (const [label, section] of [["Revisar cobros", "pagos"], ["WhatsApp", "whatsapp"], ["Consultas web", "solicitudes"], ["Preparar", "produccion"], ["Entregar", "entregas"]]) {
    await act(async () => button(label).click()); expect(go).toHaveBeenLastCalledWith(section);
  }
  expect(host.querySelector('[aria-label="Lista de pedidos"]')).toBeNull();
});
it("takes shortcuts to the expense form and calendar without writing changes", async () => {
  const go = vi.fn(), onNewOrder = vi.fn();
  await act(async () => root.render(<HoyTab orders={[]} go={go} onNewOrder={onNewOrder} onOrdersView={vi.fn()} preorderCount={0} whatsappUnread={0}/>));
  await act(async () => button("Registrar gasto").click());
  expect(go).toHaveBeenLastCalledWith("gastos", "nuevo-gasto");
  await act(async () => button("Calendario").click());
  expect(go).toHaveBeenLastCalledWith("disponibilidad");
  await act(async () => button("Nuevo pedido").click());
  expect(onNewOrder).toHaveBeenCalledOnce();
});
it("separates Zelle customers who have not uploaded a receipt from urgent payments", async () => {
  const go = vi.fn(), onOrdersView = vi.fn();
  const orders = [order("waiting", { status: 0, paymentStatus: "pending", zelleProofUrl: null }),
    order("proof", { status: 0, paymentStatus: "pending", zelleProofUrl: "proof" })];
  await act(async () => root.render(<HoyTab orders={orders} go={go} onOrdersView={onOrdersView} preorderCount={0} whatsappUnread={0} />));
  expect(button("Revisar cobros").textContent).toContain("1");
  expect(host.textContent).toContain("1 pedido Zelle espera comprobante del cliente");
  await act(async () => button("Ver pedidos en espera").click());
  expect(onOrdersView).toHaveBeenCalledWith("waiting");
});
it("keeps all prepared deliveries visible and preserves the selected filter on live updates", async () => {
  const onOpen = vi.fn();
  const orders = [order("old", { status: 3, fulfillment: "delivery", confirmedDate: "2026-10-01" }), order("undated", { status: 2, confirmedDate: null }), order("making"), order("done", { status: 4 })];
  const render = (list: Order[]) => root.render(<DeliveryQueue orders={list} onOpen={onOpen} />);
  const rows = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-label^="Abrir pedido"]')];
  await act(async () => render(orders)); expect(rows()).toHaveLength(2);
  await act(async () => rows()[0].click()); expect(onOpen).toHaveBeenCalledWith(orders[0]);
  const select = host.querySelector("select")!;
  await act(async () => { select.value = "pickup"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(rows()).toHaveLength(1); expect(rows()[0].textContent).toContain("undated");
  await act(async () => render([...orders, order("new-ready", { status: 2 })])); expect(select.value).toBe("pickup"); expect(rows()).toHaveLength(2);
  await act(async () => button("Quitar filtros").click()); expect(rows()).toHaveLength(3);
});

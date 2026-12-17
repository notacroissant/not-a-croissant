// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Order } from "../types";
import type { OrderActions } from "@/components/admin/orderWorkspaceTypes";

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken: async () => null }) }));
vi.mock("@/components/admin/OrderStatusBadge", () => ({ default: () => null }));
vi.mock("@/components/admin/ManualOrderCustomerLink", () => ({ default: () => null }));
vi.mock("@/components/admin/ManualOrderAddressReview", () => ({ default: () => null }));
vi.mock("@/components/admin/OrderWorkflow", () => ({ default: () => <div>Obrador</div> }));
vi.mock("@/components/admin/EditarPedido", () => ({ default: () => null, EstadoYPago: () => null }));
vi.mock("@/components/admin/PendingPayments", () => ({ ZelleVerifyCard: () => null }));
vi.mock("@/components/admin/EmailHistory", () => ({ default: () => null }));
vi.mock("@/components/admin/OrderResolutionActions", () => ({ default: () => null }));
vi.mock("@/components/ui/HelpTip", () => ({ default: () => null }));
vi.mock("@/components/TimeSlotPicker", () => ({ default: () => null }));
vi.mock("@/components/ui/Icon", () => ({
  default: () => null,
  IconLabel: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/components/admin/WorkTabs", () => ({
  default: ({ items, onSelect, activeKey }: { items: {key:string;label:string}[]; onSelect: (key:string) => void; activeKey: string }) => (
    <div role="tablist" aria-label="Gestionar pedido">
      {items.map(item => <button type="button" key={item.key} role="tab" id={`test-tab-${item.key}`}
        aria-selected={activeKey === item.key} onClick={() => onSelect(item.key)}>{item.label}</button>)}
    </div>
  ),
}));
import OrderWorkspaceBody from "@/components/admin/OrderWorkspaceBody";
import OrderSummaryRow from "@/components/admin/OrderSummaryRow";

const order = (patch: Partial<Order> = {}) => ({
  id: "new-1", orderNum: "NAC-NEW1", customerName: "Agustina", customerPhone: "2125550170",
  status: 0, paymentStatus: "pending", paymentMethod: "zelle", totalCents: 3500,
  fulfillment: "delivery", pickupDate: "2026-11-13", confirmedDate: null,
  timeSlot: "morning", items: [{productId:"cz",name:"Clásicas congeladas",unit:"dozen",qty:1,lineTotalCents:3000}],
  address: {line1:"123 Test St",city:"New York",zip:"10001"}, createdAt: Date.now(), ...patch,
}) as Order;
const actions = {
  confirmDate: vi.fn(async (_order:Order,_date:string,_slot:string|null) => true),
  saveNote: vi.fn(async () => true),
  cancel: vi.fn(async () => true),
  refund: vi.fn(async () => true),
  invoice: vi.fn(async () => null),
  payment: vi.fn(async () => null),
  setStatus: vi.fn(async () => null),
  edit: vi.fn(async () => null),
} as unknown as OrderActions;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.clearAllMocks();
  host=document.createElement("div");document.body.append(host);root=createRoot(host);
});
afterEach(async () => {await act(async () => root.unmount());host.remove();vi.unstubAllGlobals();});
async function render(o: Order) {
  await act(async () => root.render(<OrderWorkspaceBody order={o} actions={actions} onVerify={vi.fn(async () => {})} />));
}
const button=(label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(el=>el.textContent?.includes(label))!;

it("shows an actionable date confirmation for a newly received order at status 0", async () => {
  await render(order());
  const input=host.querySelector<HTMLInputElement>('input[aria-label="Fecha acordada"]')!;
  expect(input).not.toBeNull();
  expect(input.disabled).toBe(false);
  expect(input.value).toBe("2026-11-13");
  expect(host.querySelector('[aria-label="Resumen del pedido"]')?.textContent).toContain("viernes, 13 de noviembre de 2026");
  expect(host.querySelectorAll('[aria-label="Dónde está este pedido"] li')).toHaveLength(3);
  expect(host.textContent).toContain("Sin confirmar");
  expect(host.textContent).toContain("No solicitar aún");
  expect(host.textContent).toContain("No preparar");
  input.scrollIntoView = vi.fn();
  await act(async () => button("Elegir y confirmar fecha").click());
  expect(document.activeElement).toBe(input);
  expect(input.scrollIntoView).toHaveBeenCalled();
  expect(actions.confirmDate).not.toHaveBeenCalled();
  await act(async () => button("Confirmar fecha y avisar al cliente").click());
  expect(actions.confirmDate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({id:"new-1"}), "2026-11-13", "morning");
  expect(host.textContent).toContain("Fecha y franja guardadas");
});

it("blocks confirmation when a delivery address is missing or awaits review", async () => {
  await render(order({address: null}));
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Fecha acordada"]')?.disabled).toBe(true);
  expect(button("Confirmar fecha y avisar al cliente").disabled).toBe(true);
  expect(host.textContent).toContain("Falta dirección");
  expect(host.textContent).toContain("Antes debes revisar o completar la dirección");
  expect(actions.confirmDate).not.toHaveBeenCalled();
});

it("opens the payment tab for a Zelle proof while bank verification is pending", async () => {
  await render(order({confirmedDate:"2026-11-13",zelleProofUrl:"synthetic-proof"}));
  expect(host.querySelector('input[aria-label="Fecha acordada"]')).toBeNull();
  expect(host.textContent).toContain("Revisar Zelle");
  expect(host.textContent).toContain("Comprobante recibido; banco sin verificar");
  await act(async () => button("Revisar Zelle").click());
  expect(host.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe("test-tab-pago");
  expect(actions.confirmDate).not.toHaveBeenCalled();
});

it("opens the customer sharing control when Zelle proof is still missing", async () => {
  await render(order({fulfillment:"pickup",address:null,confirmedDate:"2026-11-13",zelleProofUrl:null}));
  const linkDetails = [...host.querySelectorAll("details")].find(el=>el.textContent?.includes("Compartir enlace con el cliente"))!;
  expect(linkDetails.open).toBe(false);
  linkDetails.scrollIntoView = vi.fn();
  await act(async () => button("Compartir enlace de pago").click());
  expect(linkDetails.open).toBe(true);
  expect(linkDetails.scrollIntoView).toHaveBeenCalled();
  expect(actions.confirmDate).not.toHaveBeenCalled();
});

it("keeps rescheduling optional when a date is already approved", async () => {
  await render(order({confirmedDate:"2026-11-13",paymentStatus:"paid"}));
  expect(host.querySelector('input[aria-label="Fecha acordada"]')).toBeNull();
  await act(async () => button("Cambiar fecha confirmada").click());
  expect(host.querySelector('input[aria-label="Fecha acordada"]')).not.toBeNull();
  expect(button("Actualizar y avisar al cliente")).not.toBeNull();
});

it("hides customer and date actions for a cancelled order", async () => {
  await render(order({cancelledAt:Date.now()}));
  expect(host.querySelector('input[aria-label="Fecha acordada"]')).toBeNull();
  expect(host.textContent).toContain("Pedido cancelado");
  expect(button("Confirmar fecha y avisar al cliente")).toBeUndefined();
});


it("shows the confirmed service day on both the order card and detail", async () => {
  const confirmed = order({ confirmedDate: "2026-12-19", pickupDate: "2026-12-20" });
  await act(async () => root.render(<OrderSummaryRow order={confirmed} onOpen={vi.fn()} />));
  expect(host.textContent).toContain("sábado, 19 de diciembre de 2026");
  expect(host.textContent).toContain("A domicilio · Por la mañana");
  expect(host.textContent).not.toContain("domingo");

  await render(confirmed);
  const overview = host.querySelector('[aria-label="Resumen del pedido"]');
  expect(overview?.textContent).toContain("sábado, 19 de diciembre de 2026");
  expect(overview?.textContent).toContain("Confirmada · Por la mañana");
});

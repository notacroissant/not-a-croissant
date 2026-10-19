// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import PrepaidPlanFields from "@/components/admin/PrepaidPlanFields";
import PrepaidPlanSummary from "@/components/admin/PrepaidPlanSummary";
import ComprobanteZelle from "@/components/admin/ComprobanteZelle";
import type { PrepaidPlanAllocation } from "../prepaidPlan";
import type { Order } from "../types";
const listeners = vi.hoisted(() => new Map<string, { next: (s: unknown) => void; error: () => void; stop: ReturnType<typeof vi.fn> }>());
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ doc: (_db: unknown, collection: string, id: string) => `${collection}/${id}`, onSnapshot: (path: string, next: (s: unknown) => void, error: () => void) => {
  const stop = vi.fn(); listeners.set(path, { next, error, stop }); return stop;
} }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken: async () => null }) }));
vi.mock("@/components/admin/useZelleProofAdmin", () => ({ useZelleProofAdmin: () => ({ adjuntar: vi.fn(), revisar: vi.fn(), quitar: vi.fn() }) }));
const plan: PrepaidPlanAllocation = { id: "fixture", deliveryNumber: 1, deliveryCount: 4, paidTotalCents: 12000, allocatedCents: 3000, paidAt: 1,
  deliveries: ["2026-10-03", "2026-10-10", "2026-10-17", "2026-10-24"].map((date, i) => ({ orderId: `o${i}`, orderNum: `NAC-TEST${i}`, date })) };
let root: Root, host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); listeners.clear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
function Fields() {
  const [weeks, setWeeks] = useState(4);
  const [active, setActive] = useState(false);
  return <PrepaidPlanFields weeks={weeks} onWeeks={setWeeks} active={active} onToggle={setActive} date="2026-10-03" total={3000} amount="120.00" onAmount={() => {}} paidAt="2026-10-01T10:00" onPaidAt={() => {}} />;
}
it("shows four dated allocations, the combined amount and explicit collection inputs", async () => {
  await act(async () => root.render(<Fields />));
  expect(host.querySelector("ol")).toBeNull();
  await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
  expect(host.querySelectorAll("li")).toHaveLength(4);
  expect(host.textContent).toContain("$120.00");
  expect(host.textContent).toContain("No se renueva automáticamente");
  expect(host.querySelector('input[inputmode="decimal"]')).not.toBeNull();
  expect(host.querySelector('input[type="datetime-local"]')).not.toBeNull();
  const weeks = host.querySelector('input[type="number"]') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(weeks, "7");
    weeks.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.querySelectorAll("li")).toHaveLength(7);
  expect(host.textContent).toContain("$210.00");
});
it("shows live delivery/payment state and opens a sibling without a new window", async () => {
  const open = vi.fn();
  await act(async () => root.render(<PrepaidPlanSummary plan={plan} currentId="o0" onOpen={open} />));
  await act(async () => {
    plan.deliveries.forEach((d,i) => listeners.get(`orders/${d.orderId}`)!.next({ id: d.orderId, exists: () => true, data: () => ({ paymentStatus: i === 3 ? "refunded" : "paid", status: i === 0 ? 4 : 0, confirmedDate: d.date }) }));
  });
  expect(host.textContent).toContain("1 de 4 entregas completadas");
  expect(host.textContent).toContain("Reembolsado");
  const buttons = host.querySelectorAll("li button");
  expect((buttons[0] as HTMLButtonElement).disabled).toBe(true);
  await act(async () => (buttons[1] as HTMLButtonElement).click());
  expect(open).toHaveBeenCalledWith("o1");
  await act(async () => listeners.get("orders/o2")!.error());
  expect(host.textContent).toContain("No se pudieron actualizar");
  expect(host.textContent).not.toContain("1 de 4 entregas completadas");
});
it.each([12000,12500])("does not offer to record a package receipt of %s as a tip", async amount => {
  const order = { id: "o0", prepaidPlan: plan, paymentMethod: "zelle", paymentStatus: "paid", totalCents: 3000, tipCents: 0, zelleProofUrl: "https://example.test/fixture.jpg", zelleProofAmountCents: amount, zelleProofReviewVersion: 2 } as Order;
  await act(async () => root.render(<ComprobanteZelle order={order} />));
  expect(host.textContent).toContain("paquete completo: $120.00");
  expect(host.textContent).not.toContain("$90.00");
  expect([...host.querySelectorAll("button")].some(b => /Anotar.*propina/.test(b.textContent || ""))).toBe(false);
});

import { describe, expect, it } from "vitest";
import { adminOrderReadiness } from "../adminOrderReadiness";
import { adminOrderAttention } from "../adminOrderAttention";
import type { Order } from "../types";

const base = (patch: Partial<Order> = {}) => ({
  id: "test", orderNum: "NAC-TEST", customerName: "Cliente", items: [],
  status: 0, paymentStatus: "pending", paymentMethod: "zelle", totalCents: 3500,
  fulfillment: "delivery", pickupDate: "2026-11-13", confirmedDate: null,
  address: { line1: "123 Sample St", city: "New York", zip: "10001" },
  ...patch,
}) as Order;
const labels = (order: Order) => adminOrderReadiness(order).map(x => [x.id,x.state,x.title]);

describe("staff order acceptance", () => {
  it("tells the staff to confirm a newly received delivery date before asking for money or production", () => {
    const o = base();
    expect(labels(o)).toEqual([
      ["date", "needs-action", "Sin confirmar"],
      ["payment", "waiting", "No solicitar aún"],
      ["production", "blocked", "No preparar"],
    ]);
    expect(adminOrderAttention(o)).toMatchObject({kind: "date", title: "Confirmar fecha y franja", tab: "pedido"});
  });
  it("distinguishes customer preference and confirmed date without implying a bank transfer", () => {
    const confirmed = base({ confirmedDate: "2026-11-13" });
    expect(labels(confirmed)).toEqual([
      ["date", "done", "Confirmada"],
      ["payment", "waiting", "Esperando cliente"],
      ["production", "blocked", "No preparar"],
    ]);
    expect(adminOrderReadiness(confirmed)[0].detail).toBe("viernes, 13 de nov");
  });
  it("needs a bank check after a receipt, not a second payment request", () => {
    const proof = base({confirmedDate: "2026-11-13", zelleProofUrl: "synthetic-proof"});
    expect(adminOrderReadiness(proof)[1]).toMatchObject({state: "needs-action",title: "Revisar Zelle"});
    expect(adminOrderAttention(proof)).toMatchObject({kind: "proof",tab:"pago"});
    expect(adminOrderReadiness(proof)[2].state).toBe("blocked");
  });
  it("marks payment verified only when the authoritative payment status is paid", () => {
    const approved = base({confirmedDate:"2026-11-13",paymentStatus:"paid"});
    expect(adminOrderReadiness(approved)[1]).toMatchObject({state:"done",title:"Confirmado"});
    expect(adminOrderReadiness(approved)[2]).toMatchObject({state:"needs-action",title:"Por preparar"});
  });
  it("asks to validate a missing or proposed new address before confirming the date", () => {
    const missing = base({address: null});
    expect(adminOrderReadiness(missing)[0]).toMatchObject({state:"blocked",title:"Falta dirección"});
    expect(adminOrderAttention(missing)).toMatchObject({kind:"address"});
    const pendingChange = base({manualCustomerAddressPending: {line1:"New",city:"New York",zip:"10001"} as Order["manualCustomerAddressPending"]});
    expect(adminOrderReadiness(pendingChange)[0].title).toBe("Falta dirección");
    expect(adminOrderAttention(pendingChange).kind).toBe("address");
  });
  it("does not hide a failed payment simply because delivery approval is pending", () => {
    const failed = base({paymentStatus: "failed", paymentMethod: "card", confirmedDate: null});
    expect(adminOrderReadiness(failed)[1]).toMatchObject({state: "needs-action",title: "Pago fallido"});
    expect(adminOrderReadiness(failed)[2]).toMatchObject({state: "blocked",title: "No preparar"});
  });
  it("keeps Zelle pickup date-approval visible even if the customer has not sent proof", () => {
    const pickup = base({fulfillment:"pickup",address: null});
    expect(adminOrderAttention(pickup)).toMatchObject({kind:"date",tab:"pedido"});
    expect(adminOrderReadiness(pickup)[1].title).toBe("Esperando cliente");
  });
  it("never authorizes a cancelled or refunded order for production", () => {
    for(const patch of [{cancelledAt:123},{paymentStatus:"refunded" as const}]) {
      const closed = base({...patch,confirmedDate:"2026-11-13"});
      expect(adminOrderReadiness(closed).every(x=>x.state === "blocked")).toBe(true);
      expect(adminOrderAttention(closed).kind).toBe("closed");
    }
  });
  it("keeps active production and final delivery distinct", () => {
    expect(adminOrderReadiness(base({status:1,confirmedDate:"2026-11-13",paymentStatus:"paid"}))[2].title).toBe("En preparación");
    expect(adminOrderReadiness(base({status:4,confirmedDate:"2026-11-13",paymentStatus:"paid"}))[2].title).toBe("Entregado");
    expect(adminOrderReadiness(base({status:4,fulfillment:"pickup",confirmedDate:"2026-11-13",paymentStatus:"paid"}))[2].title).toBe("Retirado");
  });
});

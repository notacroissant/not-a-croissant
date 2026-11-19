import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCatalogActions } from "@/components/admin/actions/catalog";
import { createOrderActions } from "@/components/admin/actions/orders";
import { createCustomerActions } from "@/components/admin/actions/customers";
import { createTeamActions } from "@/components/admin/actions/team";
import { createCommunicationActions } from "@/components/admin/actions/communications";
import type { Order } from "../types";

const getToken = vi.fn(async (): Promise<string | null> => "current-token");
const request = vi.fn();
const clients = () => ({
  ...createCatalogActions(getToken),
  ...createOrderActions(getToken),
  ...createCustomerActions(getToken),
  ...createTeamActions(getToken),
  ...createCommunicationActions(getToken),
});
const order = {
  id: "order-1",
  totalCents: 3000,
  refundedCents: 500,
  zelleProofRevision: "proof-3",
} as Order;
beforeEach(() => {
  getToken.mockReset().mockResolvedValue("current-token");
  request.mockReset().mockResolvedValue({ ok: true, json: async () => ({}) });
  vi.stubGlobal("fetch", request);
});
afterEach(() => vi.unstubAllGlobals());

describe("admin action request contracts", () => {
  it("keeps the payment proof revision and expected total guards", async () => {
    await clients().verifyPayment(order);
    expect(request).toHaveBeenCalledWith(
      "/api/orders/verify-payment",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          orderId: "order-1",
          bankConfirmed: true,
          expectedTotalCents: 3000,
          proofRevision: "proof-3",
        }),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer current-token",
        },
      }),
    );
  });
  it("preserves refund concurrency guards and does not invent an amount for full refunds", async () => {
    const { orderActions } = clients();
    await orderActions.refund(order, 700);
    expect(JSON.parse(request.mock.calls.at(-1)![1].body)).toEqual({
      orderId: "order-1",
      expectedRefundedCents: 500,
      amountCents: 700,
    });
    await orderActions.refund(order);
    expect(JSON.parse(request.mock.calls.at(-1)![1].body)).toEqual({
      orderId: "order-1",
      expectedRefundedCents: 500,
    });
    await orderActions.cancel(order, "Requested by customer");
    expect(request.mock.calls.at(-1)![0]).toBe("/api/orders/cancel");
    expect(JSON.parse(request.mock.calls.at(-1)![1].body)).toEqual({
      orderId: "order-1",
      expectedRefundedCents: 500,
      cancellationReason: "Requested by customer",
    });
  });
  it("passes manual/prepaid order payloads through and returns the new order id", async () => {
    request.mockResolvedValue({
      ok: true,
      json: async () => ({ orderId: "new-order" }),
    });
    const payload = {
      customerName: "Test",
      prepaidPlan: { weeks: 4 },
      requestId: "same-attempt",
    };
    expect(await clients().createManualOrder(payload)).toBe("new-order");
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual(payload);
  });
  it("preserves server refusal messages and the distinct error contracts of the UI", async () => {
    request.mockResolvedValue({
      ok: false,
      json: async () => ({ error: "Revisa el pago anterior" }),
    });
    const api = clients();
    await expect(api.createManualOrder({})).rejects.toThrow(
      "Revisa el pago anterior",
    );
    await expect(api.orderActions.refund(order)).rejects.toThrow(
      "Revisa el pago anterior",
    );
    await expect(api.verifyPayment(order)).rejects.toThrow(
      "Revisa el pago anterior",
    );
    expect(await api.orderActions.edit({ orderId: order.id })).toBe(
      "Revisa el pago anterior",
    );
    expect(await api.orderActions.saveNote(order, "test")).toBe(false);
    await expect(api.couponActions.save({})).rejects.toThrow(
      "Revisa el pago anterior",
    );
  });
  it("does not turn failed staff, audit or account reads into empty success", async () => {
    request.mockResolvedValue({
      ok: false,
      json: async () => ({ error: "Acceso denegado" }),
    });
    const api = clients();
    for (const read of [
      () => api.teamActions.list(),
      () => api.auditActions.list(true),
      () => api.accountActions.inspect("uid"),
    ]) {
      await expect(read()).rejects.toThrow("Acceso denegado");
    }
  });
  it("uses safe fallback errors when the server returns non-JSON", async () => {
    request.mockResolvedValue({
      ok: false,
      json: async () => {
        throw new Error("HTML response");
      },
    });
    await expect(clients().createManualOrder({})).rejects.toThrow(
      "No se pudo crear el pedido",
    );
    await expect(clients().teamActions.list()).rejects.toThrow(
      "No se pudo cargar el equipo",
    );
    expect(await clients().orderActions.edit({})).toBe(
      "No se pudo guardar el pedido.",
    );
  });
  it("refreshes the bearer token at action time rather than caching a previous session", async () => {
    const api = clients();
    await api.productActions.save({ id: "p" });
    getToken.mockResolvedValue("renewed-token");
    await api.saveConfig({ open: true });
    expect(request.mock.calls[1][1].headers.Authorization).toBe(
      "Bearer renewed-token",
    );
    expect(getToken).toHaveBeenCalledTimes(2);
  });
  it("never requests an endpoint without a session", async () => {
    getToken.mockResolvedValue(null);
    const api = clients();
    expect(await api.productActions.save({})).toBe(false);
    expect(await api.createManualOrder({})).toBeNull();
    expect(await api.sendBroadcast("subject", "message")).toBeNull();
    await expect(api.verifyPayment(order)).rejects.toThrow("sesión");
    await expect(api.teamActions.list()).rejects.toThrow("sesión");
    expect(
      await api.correosActions.save({ apagados: [], avisosInternos: [] }),
    ).toContain("sesión");
    expect(request).not.toHaveBeenCalled();
  });
  it("encodes identifiers and query values as data", async () => {
    const api = clients();
    await api.productActions.remove("x&admin=1");
    expect(request.mock.calls.at(-1)![0]).toBe(
      "/api/admin/products?id=x%26admin%3D1",
    );
    await api.couponActions.remove("A&B");
    expect(request.mock.calls.at(-1)![0]).toBe("/api/admin/coupons?code=A%26B");
    await api.teamActions.list("a+b@example.com");
    expect(request.mock.calls.at(-1)![0]).toBe(
      "/api/admin/team?q=a%2Bb%40example.com",
    );
  });
  it("reports an invitation created without an email instead of claiming delivery", async () => {
    request.mockResolvedValue({
      ok: true,
      json: async () => ({ emailSent: false }),
    });
    expect(
      await clients().teamActions.invites.send(
        "test@example.test",
        "editor",
        "es",
      ),
    ).toContain("email no salió");
  });
});


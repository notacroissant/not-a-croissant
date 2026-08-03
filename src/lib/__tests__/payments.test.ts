import { describe, expect, it } from "vitest";
import { webhookMayApply } from "../payments";

describe("webhookMayApply", () => {
  it("cobra un pedido pendiente", () => {
    expect(webhookMayApply("pending", "paid")).toBe(true);
    expect(webhookMayApply(undefined, "paid")).toBe(true);
  });

  it("marca fallido un pedido pendiente", () => {
    expect(webhookMayApply("pending", "failed")).toBe(true);
  });

  it("un aviso de fallo que llega tarde NO puede deshacer un pago", () => {
    expect(webhookMayApply("paid", "failed")).toBe(false);
  });

  it("no toca un pedido ya reembolsado", () => {
    expect(webhookMayApply("refunded", "failed")).toBe(false);
    expect(webhookMayApply("refunded", "paid")).toBe(false);
  });

  it("un pago repetido es un no-op (idempotente)", () => {
    expect(webhookMayApply("paid", "paid")).toBe(false);
  });

  it("tras un intento fallido, el cliente puede reintentar y pagar", () => {
    expect(webhookMayApply("failed", "paid")).toBe(true);
    expect(webhookMayApply("failed", "failed")).toBe(false);
  });
});

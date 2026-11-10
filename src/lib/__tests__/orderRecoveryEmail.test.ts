import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  order: {} as Record<string, unknown>,
  send: vi.fn(async (_args: unknown) => true),
  template: vi.fn((..._args: unknown[]) => ({ subject: "Order saved", body: "Checkout not finished", correo: "pedido-recibido" })),
  sms: vi.fn(async (..._args: unknown[]) => {}),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => ({ doc: (_path: string) => ({ get: async () => ({ data: () => mocks.order }) }) }),
}));
vi.mock("@/lib/orderNotifications", () => ({ sendOrderNotification: mocks.sms }));
vi.mock("@/lib/email", () => ({ sendEmail: mocks.send, orderConfirmationEmail: mocks.template }));
import { ensureOrderRecoveryEmail } from "../orderRecoveryEmail";

function seeded(patch: Record<string, unknown> = {}) {
  mocks.order = {
    userId: "buyer", orderNum: "NAC-45", totalCents: 15000, paymentStatus: "pending",
    customerConfirmationEmailAllowed: true, customerEmail: "buyer@example.test",
    locale: "en", fulfillment: "delivery", paymentMethod: "card",
    pickupDate: "2026-11-13", timeSlot: "morning",
    items: [{ productId: "cz", name: "Clásicas congeladas", qty: 3.75, unit: "dozen" }],
    ...patch,
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  seeded();
});
describe("saved-order email lifecycle", () => {
  it("sends a truthful snapshot of the original frozen delivery request", async () => {
    await ensureOrderRecoveryEmail("order-45", "buyer");
    expect(mocks.template).toHaveBeenCalledExactlyOnceWith("NAC-45", 15000, false, "en", "delivery", true, {
      items: [{ name: "Clásicas congeladas", productId: "cz", qty: 3.75, unit: "dozen" }],
      requestedDate: "2026-11-13", timeSlot: "morning",
    });
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      orderId: "order-45", to: "buyer@example.test", dedupeKey: "order-created-customer",
    }));
  });
  it.each(["paid", "refunded", "failed"] as const)("does not send a stale pending email after payment state changes to %s", async paymentStatus => {
    seeded({ paymentStatus });
    await ensureOrderRecoveryEmail("order-45", "buyer");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.template).not.toHaveBeenCalled();
  });
  it("does not send a saved-order email after cancellation", async () => {
    seeded({ cancelledAt: Date.now() });
    await ensureOrderRecoveryEmail("order-45", "buyer");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("does not send to unverified accounts or another order's owner", async () => {
    seeded({ customerConfirmationEmailAllowed: false });
    await ensureOrderRecoveryEmail("order-45", "buyer");
    seeded();
    await ensureOrderRecoveryEmail("order-45", "stranger");
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

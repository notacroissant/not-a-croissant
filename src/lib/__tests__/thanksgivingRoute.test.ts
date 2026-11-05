import { beforeEach, describe, expect, it, vi } from "vitest";
import { THANKSGIVING } from "../thanksgiving";

const { original } = vi.hoisted(() => ({ original: vi.fn(async (req: Request) => Response.json(await req.json())) }));
vi.mock("../../app/api/orders/createOrder", () => ({ POST: original }));
import { POST } from "../../app/api/orders/route";

const request = (body: unknown) => new Request("https://www.notacroissant.com/api/orders", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

describe("Thanksgiving order guard", () => {
  beforeEach(() => { original.mockClear(); });
  it("preserves the full original body for ordinary order processing", async () => {
    const body = { items: [{ productId: "cf", qty: 1 }], couponCode: "NORMAL", requestId: "existing-id", pickupDate: "2026-12-01" };
    const response = await POST(request(body));
    expect(await response.json()).toEqual(body);
    expect(original).toHaveBeenCalledTimes(1);
  });
  it("allows the holiday order through the established payment/idempotency handler", async () => {
    const body = { couponCode: THANKSGIVING.code, pickupDate: THANKSGIVING.date, fulfillment: "delivery", requestId: "same-attempt" };
    const response = await POST(request(body));
    expect(await response.json()).toEqual(body);
    expect(original).toHaveBeenCalledTimes(1);
  });
  it("rejects a different delivery date before creating or charging anything", async () => {
    const response = await POST(request({ couponCode: THANKSGIVING.code, pickupDate: "2026-11-27", fulfillment: "delivery" }));
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("THANKSGIVING_DELIVERY_DATE");
    expect(original).not.toHaveBeenCalled();
  });
  it("bounds the copied body", async () => {
    const response = await POST(request({ notes: "x".repeat(65 * 1024) }));
    expect(response.status).toBe(413);
    expect(original).not.toHaveBeenCalled();
  });
});

import { afterEach, expect, it, vi } from "vitest";
import { createOrderActions } from "@/components/admin/actions/orders";
import { cancellationReasonSuggestions, CANCELLATION_REASON_MAX_LENGTH } from "../orderCancellation";
import type { Order } from "../types";

afterEach(() => vi.unstubAllGlobals());

it("submits the exact customer-facing reason with the observed refund balance", async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  const { orderActions } = createOrderActions(async () => "test-admin");
  const order = { id: "test-order", refundedCents: 500 } as Order;
  await expect(orderActions.cancel(order, "Requested by customer")).resolves.toBe(true);
  const [url, init] = (fetch.mock.calls as unknown as [string, RequestInit][])[0];
  expect(url).toBe("/api/orders/cancel");
  expect(JSON.parse(String(init.body))).toEqual({
    orderId: "test-order", expectedRefundedCents: 500, cancellationReason: "Requested by customer",
  });
});

it.each(["es", "en"] as const)("keeps every suggested reason within the server limit (%s)", locale => {
  for (const suggestion of cancellationReasonSuggestions(locale)) {
    expect(suggestion.text.trim().length).toBeGreaterThan(0);
    expect(suggestion.text.length).toBeLessThanOrEqual(CANCELLATION_REASON_MAX_LENGTH);
  }
});

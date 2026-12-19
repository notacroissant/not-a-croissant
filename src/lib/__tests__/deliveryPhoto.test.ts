import { it, expect, vi } from "vitest";
import { hasDeliveryPhoto, PHOTO_LIFETIME } from "../deliveryPhoto";
import { statusChangeEmail } from "../email";
import { coordinationOrderBlocker } from "../whatsappCoordination";
import type { Order } from "../types";
vi.mock("server-only", () => ({}));

it("shows a delivery photo only for the matching completion for 30 days", () => {
  const order = { status: 4, deliveryPhotoAt: 10, statusEditedAt: 10, fulfillment: "delivery", cancelledAt: null } as const;
  expect(hasDeliveryPhoto(order, 11)).toBe(true);
  expect(hasDeliveryPhoto(order, 10 + PHOTO_LIFETIME)).toBe(false);
  expect(hasDeliveryPhoto({ ...order, statusEditedAt: 12 }, 13)).toBe(false);
  expect(hasDeliveryPhoto({ ...order, cancelledAt: 12 }, 13)).toBe(false);
  expect(hasDeliveryPhoto({ ...order, fulfillment:"pickup" }, 13)).toBe(false);
});

it("adds a private tracking notice only to deliveries with photos", () => {
  expect(statusChangeEmail("ABC", 4, "delivery", "es", true).body).toContain("Ver foto de entrega");
  expect(statusChangeEmail("ABC", 4, "delivery", "en", true).body).toContain("View delivery photo");
  expect(statusChangeEmail("ABC", 4, "delivery", "es", true, true).manualPhotoLink).toBe(true);
  expect(statusChangeEmail("ABC", 4, "delivery", "es").body).not.toContain("foto");
  expect(statusChangeEmail("ABC", 4, "pickup", "es", true).body).not.toContain("foto");
  expect(statusChangeEmail("ABC", 3, "delivery", "es", true).body).not.toContain("foto");
});

it("doesn't invite fixed-window customers to negotiate times", () => {
  expect(coordinationOrderBlocker({status:0, fulfillment:"delivery", timeSlot:"morning",
    deliveryWindowStart:"09:00", deliveryWindowEnd:"11:00"} as Order)).toContain("horario fijo");
});

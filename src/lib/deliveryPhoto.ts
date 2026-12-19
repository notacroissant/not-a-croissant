import type { Order } from "./types";

export const PHOTO_LIFETIME = 30 * 86400000;
export function hasDeliveryPhoto(o: Pick<Order, "status" | "statusEditedAt" | "fulfillment" | "cancelledAt" | "deliveryPhotoAt">, now = Date.now()) {
  return o.fulfillment === "delivery" && o.status === 4 && !o.cancelledAt &&
    typeof o.deliveryPhotoAt === "number" && o.deliveryPhotoAt === o.statusEditedAt && o.deliveryPhotoAt + PHOTO_LIFETIME > now;
}

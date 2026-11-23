import "server-only";
import { adminDb } from "./firebase/admin";
import { canViewPickupDetails, type PrivatePickupDetails } from "./pickupDetails";
import type { Order } from "./types";

/** Call only after verifying account ownership or the order link and email code.
 * Never persist this value in config/store, order documents or public assets. */
export function privatePickupDetails(order: Order): PrivatePickupDetails | null {
  if (!canViewPickupDetails(order)) return null;
  const address = process.env.PRIVATE_PICKUP_ADDRESS?.trim();
  if (!address) return null;
  return { address, mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` };
}

/** Recheck current payment and the exact customer recipient at send time. */
export async function pickupDetailsForEmail(orderId: string, to: string): Promise<PrivatePickupDetails | null> {
  if (!process.env.PRIVATE_PICKUP_ADDRESS?.trim() || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return null;
  const snapshot = await adminDb().doc(`orders/${orderId}`).get();
  const order = snapshot.data() as Order | undefined;
  if (!order?.customerEmail || order.customerEmail.trim().toLowerCase() !== to.trim().toLowerCase()) return null;
  return privatePickupDetails(order);
}

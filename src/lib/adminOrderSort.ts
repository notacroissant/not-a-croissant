import type { Order } from "./types";
export type AdminOrderSort = "newest" | "oldest" | "delivery";
export function sortAdminOrders(orders: Order[], sort: AdminOrderSort = "newest") {
  return [...orders].sort((a, b) => {
    const time = (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
    if (sort === "oldest") return time || a.id.localeCompare(b.id);
    if (sort === "delivery") return (a.confirmedDate || a.pickupDate || "9999").localeCompare(b.confirmedDate || b.pickupDate || "9999") || time || a.id.localeCompare(b.id);
    return -time || a.id.localeCompare(b.id);
  });
}

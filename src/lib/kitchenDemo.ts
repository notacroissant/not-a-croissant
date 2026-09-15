import { kitchenConfig, toKitchenOrder, type KitchenData } from "./kitchen";
import type { Order, OrderItem } from "./types";
import { masDias } from "./agenda";

/** Fictitious fixtures only. This module never contacts Firestore or a payment service. */
export function kitchenDemo(date: string): KitchenData {
  const line = (productId: string, qty: number): OrderItem => ({ productId, qty, name: ({ cf: "Clásicas fresh", cz: "Clásicas congeladas", dl: "Dulce de leche", jq: "Jamón y queso", cp: "Crema pastelera" } as Record<string, string>)[productId], unit: ["cf", "cz"].includes(productId) ? "dozen" : "unit", emoji: "", unitPriceCents: 0, lineTotalCents: 0 });
  const base = { confirmedDate: date, pickupDate: date, paymentStatus: "paid", status: 0, fulfillment: "pickup", cancelledAt: null };
  const fixtures = [
    { orderNum: "DEMO-101", timeSlot: 'morning', customerName: "Café de la esquina", items: [line("cf", 4), line("dl", 12)], notes: "Separar las rellenas en otra caja." },
    { orderNum: "DEMO-102", timeSlot: 'morning', customerName: "Pedido del equipo", items: [line("cf", 2), line("jq", 24)], status: 1, fulfillment: "delivery" },
    { orderNum: "DEMO-103", timeSlot: 'midday', customerName: "Caja para congelador", items: [line("cz", 4)] },
    { orderNum: "DEMO-104", timeSlot: 'midday', customerName: "Merienda del jueves", items: [line("cp", 12), line("dl", 24)], status: 2 },
    { orderNum: "DEMO-105", customerName: "Pedido ya retirado", items: [line("cf", 2)], status: 4 },
    { orderNum: "DEMO-106", customerName: "Por confirmar", items: [line("cf", 1)], confirmedDate: null, paymentStatus: "pending" },
    { orderNum: "DEMO-107", customerName: "Pedido sin fecha", items: [line("cz", 1)], confirmedDate: null, pickupDate: null },
    { orderNum: "DEMO-108", customerName: "Pedido para mañana", items: [line("cf", 6), line("cz", 2)], confirmedDate: masDias(date, 1), pickupDate: masDias(date, 1) },
  ];
  const config = kitchenConfig({ trayCapacity: 12 });
  return {
    date, config, role: "admin", syncedAt: Date.now(), complete: true,
    products: ["cf", "cz", "dl", "jq", "cp"].map(id => ({ id, name: line(id, 1).name, kind: id === "cz" ? "frozen" : "bake" })),
    orders: fixtures.map((f, i) => toKitchenOrder({ ...base, ...f, id: `demo-${i}`, createdAt: Date.now() - (i + 1) * 60000 } as Order, {}, config, "", `demo-${i}`, "demo", true)),
  };
}

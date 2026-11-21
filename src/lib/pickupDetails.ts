import type { Order } from "./types";

export type PrivatePickupDetails = { address: string; mapsUrl: string };
type PickupOrder = Pick<Order, "fulfillment" | "paymentStatus" | "cancelledAt" | "balanceDueCents">;

/** A saved checkout or uploaded receipt alone does not grant the home address. */
export function canViewPickupDetails(order: PickupOrder): boolean {
  return order.fulfillment === "pickup" && order.paymentStatus === "paid"
    && !order.cancelledAt && !(Number(order.balanceDueCents) > 0);
}

export function pickupDetailsCopy(locale: "en" | "es") {
  return locale === "en" ? {
    title: "Pickup location", directions: "Get directions",
    note: "Pickup is at a private residence, by prior order only. Please come on your confirmed date and at the agreed time.",
    pending: "Your pickup address will appear here after payment is confirmed.",
    unavailable: "We couldn't load your pickup address. Contact NOT before coming to collect your order.",
    retry: "Try again",
  } : {
    title: "Punto de recogida", directions: "Cómo llegar",
    note: "Recogida en domicilio particular, solo con pedido previo. Ven en la fecha confirmada y a la hora acordada.",
    pending: "La dirección de recogida aparecerá aquí cuando confirmemos el pago.",
    unavailable: "No pudimos cargar la dirección de recogida. Contacta con NOT antes de venir a buscar tu pedido.",
    retry: "Reintentar",
  };
}

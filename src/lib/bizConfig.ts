import { DEFAULT_DELIVERY_FEE_CENTS } from "./fees";
import { DEFAULT_INVOICE_DAYS, invoiceDaysFrom } from "./invoice";
import { normalizarBloqueadas } from "./agenda";

/**
 * Los ajustes del negocio, leídos de `config/store`.
 *
 * Vive fuera de las pantallas porque ahora hacen falta en dos sitios a la vez:
 * en Hoy —la semana necesita el tope de docenas y los días cerrados— y en
 * Ajustes › Negocio, que es donde se editan. Dos copias del mismo parseo
 * acabarían diciendo cosas distintas el día que alguien añada un campo en una
 * sola de ellas.
 *
 * Todo campo que falte o venga con la forma equivocada cae en su valor por
 * defecto: este documento lo escribe gente desde un formulario, y un `null`
 * suelto no puede dejar la tienda sin costo de envío.
 */
export interface BizConfig {
  zelleRecipient: string;
  zelleName: string;
  pickupPoints: string[];
  maxDozensPerDay: number;
  deliveryFeeCents: number;
  cardFeePct: number;
  /** Días que tiene un cliente para pagar una factura de Stripe. */
  invoiceDaysUntilDue: number;
  closedMessage: string;
}

/** Lo que ve el panel cuando todavía no hay nada guardado. */
export const BIZ_CONFIG_VACIA: BizConfig = {
  zelleRecipient: "",
  zelleName: "",
  pickupPoints: [],
  maxDozensPerDay: 0,
  deliveryFeeCents: DEFAULT_DELIVERY_FEE_CENTS,
  cardFeePct: 0,
  invoiceDaysUntilDue: DEFAULT_INVOICE_DAYS,
  closedMessage: "",
};

export function bizConfigDesde(d: Record<string, unknown> | undefined | null): BizConfig {
  const doc = d ?? {};
  return {
    zelleRecipient: typeof doc.zelleRecipient === "string" ? doc.zelleRecipient : "",
    zelleName: typeof doc.zelleName === "string" ? doc.zelleName : "",
    pickupPoints: Array.isArray(doc.pickupPoints) ? (doc.pickupPoints as unknown[]).filter((x): x is string => typeof x === "string") : [],
    maxDozensPerDay: Number(doc.maxDozensPerDay) || 0,
    deliveryFeeCents: typeof doc.deliveryFeeCents === "number" ? doc.deliveryFeeCents : DEFAULT_DELIVERY_FEE_CENTS,
    // Un recargo por tarjeta de 0 es "no cobrar recargo", y es lo mismo que no
    // tenerlo puesto: por eso sólo cuenta si es mayor que cero.
    cardFeePct: typeof doc.cardFeePct === "number" && doc.cardFeePct > 0 ? doc.cardFeePct : 0,
    invoiceDaysUntilDue: invoiceDaysFrom(doc.invoiceDaysUntilDue),
    closedMessage: typeof doc.closedMessage === "string" ? doc.closedMessage : "",
  };
}

/** ¿La tienda está tomando pedidos? Sin el campo, sí: no se cierra sola. */
export function tiendaAbierta(d: Record<string, unknown> | undefined | null): boolean {
  return (d ?? {}).preordersOpen !== false;
}

/** Los días cerrados a mano, saneados. */
export function diasCerrados(d: Record<string, unknown> | undefined | null): string[] {
  return normalizarBloqueadas((d ?? {}).blockedDates);
}

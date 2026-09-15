import { fmtQty, formatAddress } from "./format";
import type { Order } from "./types";

/**
 * Facturar un pedido por Stripe: la parte que se puede probar sin Stripe.
 *
 * La factura, el correo, la página de pago, el PDF y los recordatorios son de
 * Stripe. Aquí sólo se decide QUÉ se le pide: las líneas y si el pedido está en
 * condiciones de facturarse. Que eso viva aparte es lo que permite comprobar
 * que la suma de la factura es exactamente el total del pedido sin llamar a
 * nadie — y esa comprobación es la que evita mandarle a un cliente una factura
 * por un importe distinto del que acordó.
 */

/**
 * El plazo de pago de la casa, en días: **15**. Es el que acordó el obrador con
 * sus mayoristas, así que es lo que vale si nadie toca nada — un valor por
 * defecto que hay que acordarse de cambiar es un valor por defecto equivocado.
 * Se puede cambiar en Ajustes › Negocio.
 */
export const DEFAULT_INVOICE_DAYS = 15;
/** Stripe no cobra una factura de menos de 50¢. */
export const MIN_INVOICE_CENTS = 50;

/** El plazo guardado en config/store, acotado a algo razonable. */
export function invoiceDaysFrom(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 0) return DEFAULT_INVOICE_DAYS;
  return Math.min(90, n);
}

export interface InvoiceLine {
  description: string;
  amountCents: number;
}

/**
 * Las líneas de la factura, tal como las va a ver el cliente.
 *
 * El descuento va como una línea NEGATIVA propia y no restado del precio de la
 * mercadería: en la factura de un negocio, "Descuento — se retrasó la horneada
 * −$20" es una línea que se puede señalar en una conversación. Un precio ya
 * rebajado sin decirlo obliga al cliente a hacer la resta para entender qué le
 * cobraste, y a ti a acordarte de por qué.
 */
export function invoiceLines(o: Order): InvoiceLine[] {
  const lines: InvoiceLine[] = [];
  for (const it of o.items ?? []) {
    lines.push({ description: `${fmtQty(it.qty)} × ${it.name}`, amountCents: Math.round(it.lineTotalCents) });
  }
  const discount = Math.max(0, Math.floor(Number(o.discountCents) || 0));
  if (discount > 0) {
    const motivo = (o.discountReason ?? "").trim();
    lines.push({ description: motivo ? `Descuento — ${motivo}` : "Descuento", amountCents: -discount });
  }
  const envio = Math.max(0, Math.floor(Number(o.deliveryFeeCents) || 0));
  if (envio > 0) lines.push({ description: "Envío a domicilio", amountCents: envio });
  const tarjeta = Math.max(0, Math.floor(Number(o.cardFeeCents) || 0));
  if (tarjeta > 0) lines.push({ description: "Recargo por tarjeta", amountCents: tarjeta });
  return lines;
}

/** Lo que suman las líneas. Tiene que dar el total del pedido, y se comprueba. */
export function invoiceTotalCents(lines: InvoiceLine[]): number {
  return lines.reduce((a, l) => a + l.amountCents, 0);
}

/**
 * Por qué NO se puede facturar este pedido, en una frase para el obrador, o
 * null si se puede.
 *
 * Las razones están aquí y no repartidas por la ruta porque el botón del panel
 * pregunta lo mismo: un botón que se puede pulsar y el servidor luego rechaza
 * es peor que un botón apagado que dice por qué.
 */
export function invoiceBlocker(o: Order): string | null {
  // Las facturas son para los mayoristas y sólo para ellos.
  //
  // Un cliente de mostrador paga en el momento —por la web, por Zelle o en
  // efectivo— y mandarle una factura a quince días no tiene sentido: es un
  // negocio quien pide plazo. Además la regla vive AQUÍ, y no sólo en el botón
  // del panel, para que el servidor y la pantalla digan lo mismo: un botón que
  // se puede pulsar y el servidor luego rechaza es peor que un botón apagado
  // que dice por qué.
  if (!o.wholesale) {
    return "Las facturas son para los pedidos mayoristas. Este no lo es.";
  }
  if (o.cancelledAt) return "Este pedido está cancelado.";
  if (o.paymentStatus === "paid") return "Este pedido ya está pagado.";
  if (o.paymentStatus === "refunded") return "Este pedido está reembolsado.";
  if (o.stripeInvoiceStatus === "paid") return "La factura ya está pagada en Stripe. Revisa la sincronización del pedido antes de volver a facturar.";
  if (o.stripeInvoiceStatus === "draft" && o.stripeInvoiceId) return "Ya hay una factura en preparación en Stripe. Revísala antes de crear otra.";
  if (!(o.customerEmail ?? "").trim()) {
    return "Este pedido no tiene email del cliente, y la factura se manda por email. Agrégalo primero.";
  }
  if (!(o.items ?? []).length) return "El pedido no tiene productos.";
  if (o.totalCents < MIN_INVOICE_CENTS) return "Stripe no cobra facturas de menos de 50¢.";
  if (o.stripeInvoiceStatus === "open") {
    return "Ya hay una factura enviada y sin pagar. Puedes reenviarla desde el enlace.";
  }
  return null;
}

/** El texto que el cliente lee arriba de la factura. */
export function invoiceMemo(o: Order): string {
  const cuando = o.confirmedDate || o.pickupDate;
  const entrega = o.fulfillment === "delivery" ? "Entrega" : "Retiro";
  return `Pedido ${o.orderNum}${cuando ? ` · ${entrega} ${cuando}` : ""}`;
}

/**
 * La fecha de entrega, escrita para leerla — "viernes 22 de agosto de 2026" y
 * no "2026-08-22".
 *
 * Se arma con mediodía UTC a propósito. Una fecha guardada como "2026-08-22" se
 * interpreta a medianoche UTC, y en Nueva York eso es el DÍA ANTERIOR a las 8
 * de la tarde: la factura diría jueves 21 cuando la entrega es el viernes 22.
 * Con mediodía, ninguna zona horaria del mundo cambia el día.
 */
function fechaLarga(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/**
 * El pie de la factura: CUÁNDO se entrega, y a dónde.
 *
 * Es lo que pidió el obrador y tiene una razón de negocio: un mayorista que
 * recibe una factura a quince días necesita saber qué entrega está pagando. El
 * número de pedido de la cabecera no se lo dice; la fecha sí.
 *
 * Va en el pie y no en las líneas porque no es dinero: mezclar una fecha entre
 * los importes es la clase de cosa que hace que alguien la lea como un cargo.
 *
 * Y si todavía no hay fecha cerrada lo dice, en vez de callarse. Un pie vacío
 * se lee como "no hay entrega"; "a coordinar" se lee como lo que es.
 */
export function invoiceFooter(o: Order): string {
  const cuando = (o.confirmedDate || o.pickupDate || "").trim();
  const domicilio = o.fulfillment === "delivery";

  if (!cuando) {
    return domicilio ? "Entrega a domicilio: fecha a coordinar." : "Retiro en el obrador: fecha a coordinar.";
  }

  const linea = domicilio
    ? `Entrega a domicilio: ${fechaLarga(cuando)}`
    : `Retiro en el obrador: ${fechaLarga(cuando)}`;

  // La dirección, sólo si la hay: en la factura de un mayorista con varios
  // locales, la fecha sola no dice a CUÁL de ellos va.
  return domicilio && o.address ? `${linea} · ${formatAddress(o.address)}` : linea;
}


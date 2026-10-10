import type { Order, PaymentMethod, PaymentStatus } from "./types";

/**
 * Corregir a mano cómo y si se pagó un pedido.
 *
 * Hace falta porque la realidad de un mostrador no cabe en un formulario: el
 * cliente dijo Zelle y al final te pagó en efectivo, o pagó al recoger, o el
 * pedido entró marcado como pagado por error. Hasta ahora eso no se podía
 * arreglar desde el panel y quedaba mintiendo en las Ventas para siempre.
 *
 * Y es la parte más delicada de la aplicación, porque aquí se declara dinero.
 * Por eso las reglas viven en funciones puras: se pueden leer de un tirón y se
 * pueden probar sin base de datos, en vez de estar repartidas por una ruta.
 */

/** Los estados que una persona puede fijar a mano. */
export const ESTADOS_A_MANO: PaymentStatus[] = ["pending", "paid", "failed"];

/** Los métodos que una persona puede fijar a mano. */
export const METODOS_A_MANO: PaymentMethod[] = ["cash", "zelle", "card", "other"];

/** Los que cobra Stripe: el dinero pasó por la pasarela, con su comisión. */
const POR_STRIPE = new Set<PaymentMethod>(["card", "apple", "google"]);

export interface CambioDePago {
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  /** La propina: lo que pagó de más y decidiste quedarte. En centavos. */
  tipCents?: number;
}

/**
 * Tope de la propina: el total del pedido, y nunca más de $200.
 *
 * Una propina más grande que el pedido no es una propina, es un dedo gordo o
 * una transferencia que no era para esto. El tope no es una regla del negocio
 * —nadie decidió que las propinas se acaben en $200— sino una red: esto suma a
 * los ingresos, y un cero de más ahí ensucia las cuentas de un mes entero.
 */
export const MAX_PROPINA_CENTS = 20_000;

export function topeDePropina(o: Pick<Order, "totalCents">): number {
  const total = Math.max(0, Math.floor(Number(o.totalCents) || 0));
  return Math.min(MAX_PROPINA_CENTS, Math.max(total, 0));
}

/** Por qué NO vale esta propina, en una frase, o null. */
export function propinaBlocker(o: Pick<Order, "totalCents">, cents: unknown): string | null {
  const n = Math.floor(Number(cents));
  if (!Number.isFinite(n) || n < 0) return "La propina tiene que ser un importe positivo.";
  const tope = topeDePropina(o);
  if (n > tope) {
    return `Esa propina es más grande que el pedido. Revísala: como mucho ${(tope / 100).toFixed(2)}.`;
  }
  return null;
}

/**
 * Por qué NO se puede hacer este cambio, en una frase para el obrador, o null.
 *
 * Las tres cosas que no se dejan, y el porqué de cada una:
 *
 *  1. **Poner "reembolsado" a mano.** Marcarlo no devuelve un centavo. Quien lo
 *     hiciera creería que el cliente ya tiene su dinero, y el cliente estaría
 *     esperándolo. Los reembolsos se hacen desde el botón de reembolsar, que sí
 *     mueve el dinero de verdad.
 *  2. **Cambiar el método de un pedido que Stripe cobró.** Si hay un cobro real
 *     en Stripe, decir que fue "efectivo" no lo convierte en efectivo: sólo
 *     rompe la cuenta de comisiones y el reembolso, que necesita saber por dónde
 *     salió el dinero.
 *  3. **Tocar un pedido cancelado.** Su pago ya lo cerró la cancelación.
 */
export function bloqueoDeCambio(o: Order, c: CambioDePago): string | null {
  if (o.refundOperation && o.refundOperation.status !== "completed") {
    return "Hay una devolución pendiente de terminar. Completa o revisa esa operación antes de cambiar el pago.";
  }
  if (o.cancelledAt) {
    return "Este pedido está cancelado: su pago ya se cerró al cancelarlo.";
  }
  if (c.paymentStatus && !ESTADOS_A_MANO.includes(c.paymentStatus)) {
    return c.paymentStatus === "refunded"
      ? "Marcar «reembolsado» no devuelve el dinero. Usa el botón de reembolsar, que sí lo mueve."
      : "Ese estado de pago no existe.";
  }
  if (c.paymentMethod && !METODOS_A_MANO.includes(c.paymentMethod)) {
    return "Ese método de pago no existe.";
  }
  if (o.paymentStatus === "refunded" && c.paymentStatus && c.paymentStatus !== "refunded") {
    return "Este pedido está reembolsado. Sacarlo de ahí a mano dejaría el dinero descuadrado.";
  }
  if (c.paymentMethod && c.paymentMethod !== o.paymentMethod && cobradoPorStripe(o)) {
    return "Este pedido lo cobró Stripe. Cambiarle el método no mueve el dinero, sólo rompe la cuenta de comisiones.";
  }
  if (c.paymentMethod && c.paymentMethod !== o.paymentMethod && pagoDeFacturaPorRevisar(o)) {
    return "Comprueba primero el pago de la factura en Stripe. Aún no se ha confirmado por dónde entró el dinero.";
  }
  return null;
}

/** ¿El dinero de este pedido pasó de verdad por Stripe? */
export function cobradoPorStripe(o: Order): boolean {
  if (o.stripeInvoiceId && o.stripeInvoiceStatus !== "void") {
    return o.stripeInvoicePaymentSource === "stripe";
  }
  // The chosen method can still say Zelle/cash on an old order. The payment
  // reference, not that label, determines which gateway must be checked.
  return !!o.stripePaymentIntentId;
}

/** A paid invoice alone does not say whether Stripe collected the money. */
export function pagoDeFacturaPorRevisar(o: Order): boolean {
  return !!o.stripeInvoiceId && o.stripeInvoiceStatus !== "void" &&
    o.paymentStatus === "paid" &&
    o.stripeInvoicePaymentSource !== "stripe" && o.stripeInvoicePaymentSource !== "external";
}

export interface ResultadoDeCambio {
  /** Lo que hay que escribir en el pedido. Vacío = no hay nada que cambiar. */
  patch: Record<string, unknown>;
  /** Frase para el registro, en español y para una persona. */
  resumen: string;
  /** ¿Merece una segunda mirada? Declarar dinero cobrado siempre la merece. */
  flagged: boolean;
}

const ESTADO_ES: Record<PaymentStatus, string> = {
  pending: "sin pagar",
  paid: "pagado",
  failed: "cobro fallido",
  refunded: "reembolsado",
};

const METODO_ES: Record<PaymentMethod, string> = {
  cash: "efectivo",
  zelle: "Zelle",
  card: "tarjeta",
  apple: "Apple Pay",
  google: "Google Pay",
  other: "otro",
};

/**
 * Qué se escribe y qué se cuenta.
 *
 * Lo que no es obvio y por eso está aquí: al pasar un pedido a un método que NO
 * es de pasarela se BORRA la comisión de Stripe que tuviera anotada. Si te
 * pagaron en efectivo, Stripe no se quedó nada, y dejar esa cifra puesta
 * restaría de tu ganancia neta un dinero que nadie te cobró.
 */
export function aplicarCambio(o: Order, c: CambioDePago): ResultadoDeCambio {
  const patch: Record<string, unknown> = {};
  const partes: string[] = [];

  const estado = c.paymentStatus;
  if (estado && estado !== o.paymentStatus) {
    patch.paymentStatus = estado;
    patch.paidAt = estado === "paid" ? Date.now() : null;
    patch.paidAtSource = estado === "paid" ? "manual" : null;
    partes.push(`de ${ESTADO_ES[o.paymentStatus]} a ${ESTADO_ES[estado]}`);
  }

  const metodo = c.paymentMethod;
  if (metodo && metodo !== o.paymentMethod) {
    patch.paymentMethod = metodo;
    partes.push(`el método de ${METODO_ES[o.paymentMethod]} a ${METODO_ES[metodo]}`);
    if (!POR_STRIPE.has(metodo) && typeof o.stripeFeeCents === "number") {
      patch.stripeFeeCents = null;
      partes.push("y se quita la comisión de Stripe que tenía anotada");
    }
  }

  // La propina, sólo si cambió. Cero también es un cambio: es quitarla.
  if (typeof c.tipCents === "number" && Number.isFinite(c.tipCents)) {
    const nueva = Math.max(0, Math.floor(c.tipCents));
    const antes = Math.max(0, Math.floor(Number(o.tipCents) || 0));
    if (o.zelleProofTipReview) patch.zelleProofTipReview = false;
    if (o.tipSource !== "manual") {
      patch.tipSource = "manual";
      if (nueva === antes) partes.push("y confirmó manualmente la propina");
    }
    if (nueva !== antes) {
      patch.tipCents = nueva || null;
      partes.push(nueva > 0 ? `y se anota una propina de ${(nueva / 100).toFixed(2)}` : "y se quita la propina");
    }
  }

  // Un pedido que pasa a pagado ya no debe nada: la diferencia por cobrar que
  // hubiera dejado una edición queda saldada.
  if (patch.paymentStatus === "paid" && (o.balanceDueCents ?? 0) > 0) {
    patch.balanceDueCents = 0;
    partes.push("y se salda la diferencia por cobrar");
  }

  if (Object.keys(patch).length > 0) patch.paymentEditedAt = Date.now();

  return {
    patch,
    resumen: partes.length ? `Cambió el pago ${partes.join(", ")}` : "Sin cambios en el pago",
    // Declarar cobrado algo que la aplicación no cobró es dinero que sólo
    // existe porque alguien lo escribió. Siempre se mira dos veces.
    flagged: patch.paymentStatus === "paid",
  };
}

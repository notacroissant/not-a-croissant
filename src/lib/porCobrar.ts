import type { Order } from "./types";
import { orderDue } from "./paymentTerms";

/**
 * El dinero que te deben, separado por dónde está parado.
 *
 * Antes el panel enseñaba una sola cifra —"$200.75 en pagos pendientes de
 * confirmar (mira la pestaña Pagos)"— que estaba mal por dos lados a la vez:
 *
 *  1. **Contaba los pedidos cancelados.** Un pedido que se cayó sin cobrarse
 *     seguía sumando como dinero en camino. Nadie te debe nada por un pedido
 *     que no existe.
 *  2. **Te mandaba a un sitio donde no estaba.** La pestaña Pagos sólo enseña
 *     los Zelle por verificar, pero la cifra sumaba TODO lo sin pagar. Ibas a
 *     buscar doscientos dólares a una lista donde no había doscientos dólares.
 *
 * De ahí que no se supiera de dónde salía el número: no salía de ningún sitio
 * que se pudiera mirar.
 *
 * Ahora son cuatro montones, y cada uno se puede abrir y contar. Un número que
 * no se puede explicar no sirve para decidir nada.
 */

export interface MontonPorCobrar {
  /** Qué es este dinero, en una frase para el obrador. */
  etiqueta: string;
  cents: number;
  pedidos: number;
  /** Qué hacer con él. Vacío = no hay nada que hacer, sólo esperar. */
  accion: string;
}

export interface PorCobrar {
  totalCents: number;
  montones: MontonPorCobrar[];
}

/** ¿Este pedido sigue vivo? Un cancelado no debe nada. */
function vivo(o: Order): boolean {
  return !o.cancelledAt;
}

function cents(o: Order): number {
  return orderDue(o);
}

/**
 * En qué montón cae un pedido sin cobrar. UNO, nunca dos.
 *
 * Que sea una sola función y no tres filtros sueltos es lo que garantiza que
 * los montones sumen el total. Con filtros sueltos, un pedido que es a la vez
 * un Zelle sin verificar y una factura abierta —que existe: un mayorista puede
 * pagar la factura por transferencia— caía en los dos y el total salía el
 * doble. Lo encontró una prueba, no una revisión.
 *
 * La factura manda sobre el Zelle porque es el estado más concreto: si hay una
 * factura en la calle, el dinero lo está persiguiendo Stripe y ahí es donde se
 * mira.
 */
type Monton = "factura" | "zelle" | "entrega";

function montonDe(o: Order): Monton | null {
  if (!vivo(o) || o.paymentStatus !== "pending") return null;
  if (o.stripeInvoiceStatus === "open") return "factura";
  if (o.paymentMethod === "zelle") return "zelle";
  return "entrega";
}

/** Los Zelle que el cliente dice haber mandado y tú todavía no miraste. */
export function zellePorVerificar(orders: Order[]): Order[] {
  return orders.filter((o) => montonDe(o) === "zelle");
}

/** Las facturas mayoristas mandadas y sin pagar: el plazo corre. */
export function facturasAbiertas(orders: Order[]): Order[] {
  return orders.filter((o) => montonDe(o) === "factura");
}

/**
 * Lo sin cobrar que no es ni un Zelle por mirar ni una factura en la calle:
 * el efectivo que se paga al entregar, y los pedidos que quedaron a medias.
 */
export function restoSinCobrar(orders: Order[]): Order[] {
  return orders.filter((o) => montonDe(o) === "entrega");
}

/**
 * Las diferencias por cobrar: pedidos ya pagados que crecieron al editarlos.
 *
 * Éste sí es un montón aparte de verdad y no se pisa con los otros tres: un
 * pedido con diferencia está PAGADO, así que `montonDe` lo deja fuera.
 *
 * Este dinero no aparecía en ninguna cifra del panel, y es el más fácil de
 * perder: el pedido dice "pagado", así que nada te recuerda que te quedaron
 * debiendo la diferencia.
 */
export function diferenciasPorCobrar(orders: Order[]): Order[] {
  return orders.filter((o) => vivo(o) && o.paymentStatus === "paid" && orderDue(o) > 0);
}

function suma(orders: Order[], deCada: (o: Order) => number = cents): number {
  return orders.reduce((a, o) => a + deCada(o), 0);
}

/** Los cuatro montones, sin los vacíos, y lo que suman. */
export function porCobrar(orders: Order[]): PorCobrar {
  const zelle = zellePorVerificar(orders);
  const facturas = facturasAbiertas(orders);
  const resto = restoSinCobrar(orders);
  const diferencias = diferenciasPorCobrar(orders);

  const montones: MontonPorCobrar[] = [
    {
      etiqueta: "Zelle por verificar",
      cents: suma(zelle),
      pedidos: zelle.length,
      accion: "Míralos en Pagos",
    },
    {
      etiqueta: "Facturas mandadas, sin pagar",
      cents: suma(facturas),
      pedidos: facturas.length,
      accion: "El plazo corre — las paga Stripe sola",
    },
    {
      etiqueta: "Se cobra al entregar",
      cents: suma(resto),
      pedidos: resto.length,
      accion: "",
    },
    {
      etiqueta: "Diferencias por cobrar",
      cents: suma(diferencias, (o) => Math.max(0, Math.floor(Number(o.balanceDueCents) || 0))),
      pedidos: diferencias.length,
      accion: "Cóbralas por fuera",
    },
  ].filter((m) => m.cents > 0);

  return { totalCents: montones.reduce((a, m) => a + m.cents, 0), montones };
}

import { lineTotalCents, snapQtyAdmin, wholesaleById, MAX_QTY } from "./catalog";
import { cardFeeFor } from "./fees";
import type { Order, OrderItem, Product } from "./types";

/**
 * Editar un pedido que ya existe: el cálculo, sin Firebase.
 *
 * Todo lo que decide números vive aquí y no en la ruta, porque es la parte que
 * mueve dinero de verdad y la única forma honesta de estar seguro de ella es
 * poder probarla sola. La ruta se queda con lo que no se puede probar sin una
 * base de datos: leer, escribir y avisar.
 *
 * Los precios se recalculan SIEMPRE desde el catálogo, igual que en
 * /api/orders y /api/admin/manual-order. Lo que manda el navegador es qué
 * producto y cuánto; nunca cuánto cuesta.
 */

/** Tope de líneas distintas en un pedido editado (el mismo del pedido manual). */
export const MAX_EDIT_ITEMS = 40;
/** Un motivo de descuento es una frase, no un ensayo. */
export const MAX_REASON_LEN = 200;

/** Lo que pide el panel: un producto y cuánto, y nada más. */
export interface EditLine {
  productId: string;
  qty: number;
}

/** El descuento tal como se escribe en el panel: en % o en dólares. */
export interface EditDiscount {
  mode: "percent" | "fixed";
  /** percent: 0–100. fixed: CENTAVOS. */
  value: number;
  reason: string;
}

export const NO_DISCOUNT: EditDiscount = { mode: "fixed", value: 0, reason: "" };

/**
 * Pasar un pedido de retiro a domicilio, o al revés.
 *
 * No es un dato más del pedido: cambia el TOTAL, porque aparece o desaparece
 * el envío. Por eso entra por aquí, por el mismo sitio donde se recalcula todo
 * lo demás, y no por una ruta suya que escribiría el pedido sin volver a hacer
 * la cuenta ni pasar por la regla del dinero.
 */
export interface CambioDeEntrega {
  fulfillment: "pickup" | "delivery";
  /** Lo que se cobra por llevarlo. Se ignora si pasa a retiro. */
  deliveryFeeCents: number;
}

export interface RecalcResult {
  items: OrderItem[];
  itemsCents: number;
  discountCents: number;
  discountReason: string;
  fulfillment: "pickup" | "delivery";
  deliveryFeeCents: number;
  cardFeeCents: number;
  totalCents: number;
  dozens: number;
  /**
   * Cuánto hay que MOVER del stock de cada producto, con signo: positivo =
   * sacar (el pedido creció), negativo = devolver (el pedido encogió). Sólo
   * aparecen los productos que cambiaron.
   */
  stockDelta: Record<string, number>;
}

/**
 * El catálogo con el que hay que contar ESTE pedido.
 *
 * Un pedido mayorista se recalcula con la lista mayorista, también al
 * editarlo — si no, tocar la cantidad de un pedido de un café lo repreciaría a
 * precio de mostrador y el cliente recibiría una factura al doble sin que
 * nadie lo hubiera decidido. Vive aquí, en una sola función, para que el panel
 * y el servidor no puedan responder distinto.
 */
export function catalogFor(
  order: Pick<Order, "wholesale">,
  catalogById: Record<string, Product>
): Record<string, Product> {
  return order.wholesale ? wholesaleById(catalogById) : catalogById;
}

/** El descuento en centavos, ya acotado a lo que se puede descontar. */
export function discountCentsFor(d: EditDiscount, itemsCents: number): number {
  if (!d || !Number.isFinite(d.value) || d.value <= 0) return 0;
  const raw = d.mode === "percent" ? (itemsCents * Math.min(100, d.value)) / 100 : d.value;
  return Math.max(0, Math.min(itemsCents, Math.round(raw)));
}

/** Keep an existing discount editable without inventing a new audit reason. */
export function missingDiscountReason(
  order: Pick<Order, "discountCents" | "discountReason">,
  next: Pick<RecalcResult, "discountCents" | "discountReason">
): boolean {
  if (next.discountCents <= 0 || next.discountReason.trim()) return false;
  // Coupons and older orders can legitimately have a discount without a reason.
  // Require one only when its effective amount changes, or to avoid erasing an
  // existing reason while retaining the discount.
  return next.discountCents !== (order.discountCents ?? 0) || !!order.discountReason?.trim();
}

/**
 * El pedido recalculado a partir de las líneas nuevas.
 *
 * `deliveryFeeCents` NO se toca: el reparto ya se acordó y cambiar la cantidad
 * de medialunas no cambia el viaje.
 *
 * El **recargo por tarjeta tampoco se recalcula en un pedido ya pagado**. Ese
 * dinero ya se lo quedó Stripe en el cobro original; volver a calcularlo sobre
 * un total nuevo inventaría un cargo que nadie hizo, y encima lo cobraría dos
 * veces si el pedido crece. Sólo se recalcula si el pedido sigue sin pagarse y
 * ya traía recargo — a un pedido que nunca lo tuvo no se le añade uno ahora.
 */
export function recalcOrder(
  order: Pick<Order, "paymentStatus" | "deliveryFeeCents" | "cardFeeCents" | "items" | "fulfillment">,
  catalogById: Record<string, Product>,
  lines: EditLine[],
  discount: EditDiscount = NO_DISCOUNT,
  cardFeePct = 0,
  entrega?: CambioDeEntrega
): RecalcResult {
  const items: OrderItem[] = [];
  let itemsCents = 0;
  let dozens = 0;
  const nuevas: Record<string, number> = {};

  for (const l of (lines ?? []).slice(0, MAX_EDIT_ITEMS)) {
    const p = catalogById[l?.productId];
    // Producto desconocido fuera ANTES de snapQtyAdmin, que lee p.unit.
    if (!p) continue;
    // snapQtyAdmin y no snapQty: el mínimo del producto es una regla de la
    // tienda, no del mostrador — el mismo criterio que el pedido manual.
    const qty = Math.min(snapQtyAdmin(p, Number(l.qty)), MAX_QTY);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    // Si el panel manda el mismo producto dos veces, se suma una sola línea.
    if (nuevas[p.id]) continue;
    nuevas[p.id] = qty;
    const lineTotal = lineTotalCents(p, qty);
    itemsCents += lineTotal;
    dozens += qty * p.dozenFactor;
    items.push({
      productId: p.id,
      name: p.nameEs,
      emoji: p.emoji,
      unit: p.unit,
      qty,
      unitPriceCents: p.priceCents,
      lineTotalCents: lineTotal,
    });
  }

  // Editing paid products preserves the server-awarded gifts and their zero
  // price. They stay separate even when the same product is also purchased.
  for (const gift of order.items.filter(i => i.promotionGift)) {
    items.push({ ...gift });
    nuevas[gift.productId] = (nuevas[gift.productId] ?? 0) + gift.qty;
    dozens += gift.qty * (catalogById[gift.productId]?.dozenFactor ?? (gift.unit === "dozen" ? 1 : 1 / 12));
  }

  const discountCents = discountCentsFor(discount, itemsCents);
  // Sin cambio de entrega, el envío es el que ya tenía: editar productos no
  // recalcula lo que cuesta llevarlo. Con cambio, manda el nuevo — y un retiro
  // no paga envío, así que pasar a retiro lo borra.
  const fulfillment = entrega?.fulfillment ?? (order.fulfillment === "delivery" ? "delivery" : "pickup");
  const deliveryFeeCents = !entrega
    ? // Sin cambio de entrega el envío se copia TAL CUAL, sin mirar siquiera si
      // el pedido es a domicilio. Derivarlo del tipo de entrega borraba el
      // envío de cualquier pedido cuyo documento no lo dijera — que los hay, de
      // antes de que el campo existiera — y ese borrado es dinero que se pierde
      // sin que nadie lo pida. Lo encontró una prueba que ya estaba escrita.
      Math.max(0, Math.floor(Number(order.deliveryFeeCents) || 0))
    : entrega.fulfillment === "delivery"
      ? Math.max(0, Math.floor(Number(entrega.deliveryFeeCents) || 0))
      : 0;
  const base = Math.max(0, itemsCents + deliveryFeeCents - discountCents);

  const previoTarjeta = Math.max(0, Math.floor(Number(order.cardFeeCents) || 0));
  const recalcularTarjeta = order.paymentStatus !== "paid" && previoTarjeta > 0;
  const cardFeeCents = recalcularTarjeta ? cardFeeFor(base, cardFeePct) : previoTarjeta;

  // El delta de stock: lo que hay ahora contra lo que había antes.
  const antes: Record<string, number> = {};
  for (const it of order.items ?? []) {
    antes[it.productId] = (antes[it.productId] ?? 0) + (Number(it.qty) || 0);
  }
  const stockDelta: Record<string, number> = {};
  for (const id of new Set([...Object.keys(antes), ...Object.keys(nuevas)])) {
    const d = (nuevas[id] ?? 0) - (antes[id] ?? 0);
    if (Math.abs(d) > 0.0001) stockDelta[id] = d;
  }

  return {
    items,
    itemsCents,
    discountCents,
    discountReason: typeof discount?.reason === "string" ? discount.reason.trim().slice(0, MAX_REASON_LEN) : "",
    fulfillment,
    deliveryFeeCents,
    cardFeeCents,
    totalCents: base + cardFeeCents,
    dozens: Math.round(dozens * 100) / 100,
    stockDelta,
  };
}

export type PaymentOutcome =
  | { kind: "none" }
  /** Hay que devolverle esto AHORA. */
  | { kind: "refund"; cents: number }
  /** Queda debiendo esto en total (absoluto, no acumulativo). */
  | { kind: "due"; cents: number };

/** Referencia para la cuenta del dinero de un pedido. */
export type PaidRef = Pick<Order, "paymentStatus" | "totalCents" | "refundedCents" | "chargedCents">;

/**
 * Lo que de verdad se le cobró al cliente por este pedido.
 *
 * Normalmente es `totalCents`. Pero editar un pedido REESCRIBE `totalCents`, y
 * a partir de ahí la factura y el cobro dejan de ser la misma cifra: por eso la
 * primera edición de un pedido pagado deja anotado `chargedCents` y todas las
 * cuentas de dinero pasan por aquí.
 */
export function chargedCentsOf(order: PaidRef): number {
  const anotado = Math.floor(Number(order.chargedCents));
  if (Number.isFinite(anotado) && anotado > 0) return anotado;
  return Math.max(0, Math.floor(Number(order.totalCents) || 0));
}

/** Lo que el cliente tiene puesto ahora mismo: cobrado menos devuelto. */
export function netPaidCents(order: PaidRef): number {
  const reembolsado = Math.max(0, Math.floor(Number(order.refundedCents) || 0));
  return Math.max(0, chargedCentsOf(order) - reembolsado);
}

/**
 * Qué pasa con el dinero cuando un pedido cambia de total.
 *
 * La regla, que es una decisión del negocio y no un detalle técnico:
 *
 *  - Si el pedido **no está pagado**, no pasa nada: todavía no hay dinero
 *    movido, y el cliente pagará el total nuevo cuando pague.
 *  - Si está pagado y el total **baja**, se le devuelve la diferencia.
 *  - Si está pagado y el total **sube**, la aplicación **no cobra nada**. A
 *    nadie se le puede cargar más dinero sin que lo autorice. Queda anotada
 *    una *diferencia por cobrar* que el obrador cobra por fuera.
 *
 * Se compara contra lo que el cliente pagó DE NETO —lo cobrado de verdad menos
 * lo ya reembolsado—, así que un pedido con un reembolso parcial encima sigue
 * dando la cuenta correcta y editarlo dos veces seguidas no devuelve dos veces.
 */
export function paymentOutcome(order: PaidRef, totalDespues: number): PaymentOutcome {
  if (order.paymentStatus !== "paid") return { kind: "none" };
  const diff = Math.round(totalDespues) - netPaidCents(order);
  if (diff === 0) return { kind: "none" };
  return diff < 0 ? { kind: "refund", cents: -diff } : { kind: "due", cents: diff };
}

/** Una línea que cambió, para el registro y para el correo. */
export interface LineChange {
  productId: string;
  name: string;
  before: number;
  after: number;
}

/** Qué líneas cambiaron entre el pedido viejo y el nuevo. */
export function lineChanges(before: OrderItem[], after: OrderItem[]): LineChange[] {
  const nombre: Record<string, string> = {};
  const a: Record<string, number> = {};
  const b: Record<string, number> = {};
  for (const it of before ?? []) {
    a[it.productId] = (a[it.productId] ?? 0) + (Number(it.qty) || 0);
    nombre[it.productId] = it.name;
  }
  for (const it of after ?? []) {
    b[it.productId] = (b[it.productId] ?? 0) + (Number(it.qty) || 0);
    nombre[it.productId] = it.name;
  }
  const out: LineChange[] = [];
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[id] ?? 0;
    const y = b[id] ?? 0;
    if (Math.abs(y - x) > 0.0001) out.push({ productId: id, name: nombre[id] ?? id, before: x, after: y });
  }
  return out;
}

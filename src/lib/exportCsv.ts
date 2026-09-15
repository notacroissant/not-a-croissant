import { describeItems } from "./format";
import { paymentDate } from "./paymentDate";
import { STATUS_LABELS } from "./catalog";
import { ingresoDe, propinaDe, reembolsadoDe } from "./ingresos";
import { orderStripeFeeCents } from "./fees";
import type { Expense, Order } from "./types";

/**
 * Los CSV que se descarga el obrador para su contabilidad.
 *
 * Viven fuera de la pantalla porque este archivo no lo lee una persona: lo abre
 * una hoja de cálculo, y de ahí salen las cuentas del negocio. Una columna de
 * más o un número mal formateado no se ve —el archivo abre igual— y acaba en la
 * declaración de alguien. Aquí se puede probar fila por fila.
 */

/**
 * Una celda, sin comillas rotas y sin fórmulas.
 *
 * Lo de las comillas es lo de siempre. Lo otro es un agujero de verdad: Excel y
 * Google Sheets EJECUTAN cualquier celda que empiece por `=`, `+`, `-`, `@` o
 * un tabulador. Como el nombre y la nota los escribe el cliente, alguien podía
 * llamarse `=IMPORTXML(...)` y esperar a que la dueña abriera el CSV de su
 * contabilidad. Un apóstrofo delante lo convierte en texto, que es lo que
 * siempre debió ser.
 */
function esc(v: string | number): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function tabla(header: string[], rows: (string | number)[][]): string {
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

const dolares = (cents: number) => (cents / 100).toFixed(2);

/**
 * Los pedidos.
 *
 * Van CINCO columnas de dinero y no una, porque son cinco cosas distintas: lo
 * que costó el pedido, lo que dejó de propina, lo que se le devolvió, lo que
 * entró de verdad y lo que se quedó Stripe. Con una sola columna habría que
 * elegir cuál mentir.
 *
 * Las dos últimas se añadieron después y por el mismo motivo: sin ellas, quien
 * lea esto ve una venta de $30 que en el banco fueron $28.83, y no tiene de
 * dónde sacar la diferencia. La comisión de Stripe es un gasto deducible y ya
 * estaba guardada en cada pedido — sólo que no salía por aquí.
 *
 * Y «Cobrado» sólo lleva cifra si el pedido está PAGADO. Se exportan todos los
 * pedidos —pendientes, cancelados y reembolsados incluidos—, así que una
 * columna que dijera «cobrado» en un pedido sin pagar es exactamente el tipo de
 * número que se suma sin mirar y acaba en una declaración.
 */
export function ordersToCsv(orders: Order[]): string {
  return tabla(
    [
      "Pedido",
      "Fecha",
      "Cliente",
      "Email",
      "Items",
      "Total USD",
      "Propina USD",
      "Reembolsado USD",
      "Cobrado USD",
      "Comisión Stripe USD",
      "Pago",
      "Estado pago",
      "Entrega",
      "Estado",
      "Fecha de cobro",
      "Fecha de entrega",
    ],
    orders.map((o) => [
      o.orderNum,
      new Date(o.createdAt).toISOString(),
      o.customerName,
      o.customerEmail,
      describeItems(o.items),
      dolares(o.totalCents),
      dolares(propinaDe(o)),
      dolares(reembolsadoDe(o)),
      // «Cobrado» ya viene con el reembolso restado (ver ingresos.ts): es el
      // dinero que se quedó de verdad, no el que llegó a pasar por la cuenta.
      o.paymentStatus === "paid" ? dolares(ingresoDe(o)) : "0.00",
      dolares(orderStripeFeeCents(o)),
      o.paymentMethod,
      o.paymentStatus,
      o.fulfillment,
      STATUS_LABELS[o.status],
      paymentDate(o) ? new Date(paymentDate(o)!).toISOString() : "",
      o.confirmedDate || o.pickupDate || "",
    ])
  );
}

/** Los gastos. */
export function expensesToCsv(expenses: Expense[]): string {
  return tabla(
    ["Fecha", "Categoría", "Monto USD", "Nota", "Factura"],
    expenses.map((e) => [e.date, e.category, dolares(e.amountCents), e.note ?? "", e.receiptUrl ?? ""])
  );
}


import type { AssistantFact } from "./businessAssistant";
import type { KitchenData } from "./kitchen";

/** Operational facts are calculated by code. The model only explains these facts. */
export function todayFacts(kitchen: KitchenData, unread: number, inquiries: number) {
  const facts: AssistantFact[] = [];
  const add = (id: string, label: string, value: string, href: string) => facts.push({ id, label, value, href });
  const live = kitchen.orders.filter(o => o.stage !== "excluded" && o.stage !== "done");
  const today = live.filter(o => o.date === kitchen.date);
  const late = live.filter(o => o.date && o.date < kitchen.date);
  const undated = live.filter(o => !o.date);
  add("today-date", "Fecha del resumen · Nueva York", kitchen.date, "/app/admin?s=hoy");
  add("today-orders", "Pedidos activos para hoy", String(today.length), "/app/admin?s=pedidos");
  add("today-review", "Pedidos de hoy por revisar antes de preparar", String(today.filter(o => o.stage === "review").length), "/app/admin?s=pedidos");
  add("today-overdue", "Pedidos activos con fecha anterior a hoy", String(late.length), "/app/admin?s=pedidos");
  add("today-undated", "Pedidos activos sin fecha", String(undated.length), "/app/admin?s=pedidos");
  add("today-whatsapp", "Conversaciones con mensajes sin leer", String(unread), "/app/admin?s=whatsapp");
  add("today-inquiries", "Consultas del formulario sin resolver", String(inquiries), "/app/admin?s=solicitudes");
  const priority = [...late, ...today.filter(o => o.stage === "review"), ...undated, ...today.filter(o => o.stage !== "review")];
  const unique = [...new Map(priority.map(o => [o.id, o])).values()];
  for (const [i, order] of unique.slice(0, 30).entries()) {
    const state = ({ review: "Por revisar", queued: "Por empezar", working: "En preparación", ready: "Listo", transit: "En reparto", done: "Entregado", excluded: "Excluido" })[order.stage];
    add(`today-order-${i}`, `Pedido ${order.orderNum}`, `${order.date || "Sin fecha"} · ${state} · ${order.fulfillment === "delivery" ? "Delivery" : "Retiro"}${order.reasons.length ? ` · ${order.reasons.join("; ")}` : ""}`, `/app/admin?s=pedidos&q=${encodeURIComponent(order.orderNum)}`);
  }
  const warnings = ["Lectura de este momento. Incluye pendientes anteriores, no solo pedidos creados hoy. No cambia pedidos, confirma pagos ni envía mensajes.", "Los cobros de pedidos ya entregados y las incidencias contables se revisan en Cobros; este resumen se centra en pedidos activos y atención."];
  if (!kitchen.complete) warnings.push("Lectura incompleta: los conteos son parciales. Abre los apartados antes de tomar decisiones.");
  if (unique.length > 30) warnings.push("Se muestran los primeros 30 pedidos prioritarios; abre Pedidos para revisar el resto.");
  return { facts, warnings };
}

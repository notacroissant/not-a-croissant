import { PREPARATION_LABEL, STAGE_LABEL, type KitchenOrder } from "@/lib/kitchen";
import { timeSlotLabel } from "@/lib/serviceSchedule";

export function shortDate(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("es-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export default function OrderCard({ order: o, admin, disabled, onReady, onAdvance, onUndo, onReview }: {
  order: KitchenOrder; admin: boolean; disabled: boolean;
  onReady: () => void; onAdvance: () => void; onUndo: () => void; onReview: () => void;
}) {
  const active = !["excluded", "done"].includes(o.stage);
  const needsReview = active && o.status < 2 && (!o.confirmed || (!o.paid && !o.approved) || !o.lines.length || o.lines.some(l => l.units === null || l.kind === "unknown"));
  const canReady = active && !needsReview && o.status < 2;
  const handoff = active && o.status >= 2;
  const handoffBlocked = handoff && o.paymentPending && !admin;
  const canReview = active && admin && o.status === 0;
  const hasOptions = (canReady && o.status === 0) || (canReview && !needsReview);

  return <article className={`kitchen-order stage-${o.stage}`} aria-label={`Pedido ${o.orderNum}`}>
    <header><b>{o.orderNum}</b><span>{STAGE_LABEL[o.stage]}</span></header>
    <h3>{o.customerName}</h3>
    <p className="kitchen-order-meta">{o.fulfillment === "delivery" ? "Reparto" : "Retiro"} · {o.date ? shortDate(o.date) : "Sin fecha"}{o.confirmed ? " · confirmada" : " · por confirmar"}</p>
    <p className="kitchen-order-slot">{timeSlotLabel(o.timeSlot)}</p>
    <ul>{o.lines.map((l, i) => <li key={`${l.productId}-${i}`}><strong>{l.units ?? "?"}<small>u</small></strong><div>{l.name}<small className={`kind-${l.kind}`}>{PREPARATION_LABEL[l.kind]}</small></div></li>)}</ul>
    {o.note && <p className="kitchen-order-note">{o.note}</p>}
    <p className={`kitchen-payment ${o.paymentPending ? "is-pending" : ""}`}>{o.paid ? "Pago confirmado" : o.approved ? "Preparación autorizada · pago pendiente" : "Pago pendiente"}</p>
    {needsReview && o.reasons.length > 0 && <ul className="kitchen-reasons">{o.reasons.map(r => <li key={r}>{r}</li>)}</ul>}
    <footer>
      {needsReview && canReview && <button className="kitchen-primary" disabled={disabled} onClick={onReview}>Confirmar pedido →</button>}
      {needsReview && (!canReview) && <p>Administración debe revisar este pedido antes de continuar.</p>}
      {canReady && <><button className="kitchen-primary" disabled={disabled} onClick={onReady}>Marcar listo →</button><p>Cuando esté preparado y empaquetado. Se avisa al cliente.</p></>}
      {handoff && <button className="kitchen-primary" disabled={disabled || handoffBlocked} onClick={onAdvance}>{o.status === 2 && o.fulfillment === "delivery" ? "Enviar a reparto" : "Marcar entregado"} →</button>}
      {handoffBlocked && <p>Pago pendiente: administración debe autorizar la entrega.</p>}
      {hasOptions && <details className="kitchen-order-options">
        <summary>Más opciones</summary>
        {canReady && o.status === 0 && <button disabled={disabled} onClick={onAdvance}>Registrar en preparación</button>}
        {canReview && !needsReview && <button disabled={disabled} onClick={onReview}>Cambiar fecha y franja</button>}
        {canReady && o.status === 0 && <p>Registrar el inicio es opcional. Puedes marcar listo directamente al terminar.</p>}
      </details>}
      {o.canUndo && <button disabled={disabled} onClick={onUndo}>Deshacer último cambio</button>}
    </footer>
  </article>;
}

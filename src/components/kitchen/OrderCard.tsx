import { PREPARATION_LABEL, STAGE_LABEL } from "@/lib/kitchen";
import OrderActions, { type OrderActionProps } from "./OrderActions";
import { timeSlotLabel } from "@/lib/serviceSchedule";

export function shortDate(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("es-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export default function OrderCard({ order: o, admin, disabled, onReady, onAdvance, onUndo, onReview, selection }: OrderActionProps & { selection?: { checked: boolean; disabled: boolean; onChange: (checked: boolean) => void } }) {
  return <article className={`kitchen-order stage-${o.stage}`} aria-label={`Pedido ${o.orderNum}`}>
    <header>{selection && <label className="kitchen-select-order"><input type="checkbox" aria-label={`Seleccionar pedido ${o.orderNum}`} checked={selection.checked} disabled={disabled || selection.disabled} onChange={e => selection.onChange(e.target.checked)} /></label>}<b>{o.orderNum}</b><span>{STAGE_LABEL[o.stage]}</span></header>
    <h3>{o.customerName}</h3>
    <p className="kitchen-order-meta">{o.fulfillment === "delivery" ? "Reparto" : "Retiro"} · {o.date ? shortDate(o.date) : "Sin fecha"}{o.confirmed ? " · confirmada" : " · por confirmar"}</p>
    <p className="kitchen-order-slot">{timeSlotLabel(o.timeSlot)}</p>
    <ul>{o.lines.map((l, i) => <li key={`${l.productId}-${i}`}><strong>{l.units ?? "?"}<small>u</small></strong><div>{l.name}<small className={`kind-${l.kind}`}>{PREPARATION_LABEL[l.kind]}</small></div></li>)}</ul>
    {o.note && <p className="kitchen-order-note">{o.note}</p>}
    <p className={`kitchen-payment ${o.paymentPending ? "is-pending" : ""}`}>{o.paid ? "Pago confirmado" : o.approved ? "Preparación autorizada · pago pendiente" : "Pago pendiente"}</p>
    {o.status < 2 && o.reasons.length > 0 && <ul className="kitchen-reasons">{o.reasons.map(r => <li key={r}>{r}</li>)}</ul>}
    {!selection && <OrderActions order={o} admin={admin} disabled={disabled} onReady={onReady} onAdvance={onAdvance} onUndo={onUndo} onReview={onReview} />}
  </article>;
}

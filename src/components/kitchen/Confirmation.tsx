"use client";
import { DeliveryPhotoPicker, useDeliveryPhoto } from "@/components/DeliveryPhotoPicker";
import { useEffect, useRef, useState } from "react";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import { hasValidKitchenProducts, validKitchenDate, type KitchenOrder } from "@/lib/kitchen";
import { timeSlotLabel, type TimeSlot } from "@/lib/serviceSchedule";
import { shortDate } from "./OrderCard";
import "./workflow.css";

export type KitchenConfirmation = { order: KitchenOrder; action: "confirm" | "approve" | "advance"; title: string; message: string; extra?: { date?: string; allowUnpaid?: boolean } };

export function reviewConfirmation(order: KitchenOrder, fallbackDate: string, action: "confirm" | "approve"): KitchenConfirmation {
  const customer = `${order.orderNum} · ${order.customerName}`;
  if (action === "approve") {
    return { order, action, title: "¿Preparar antes de cobrar?", message: customer };
  }
  return {
    order, action, title: order.fixedDeliveryHours ? (order.confirmed ? "Cambiar fecha" : "Confirmar fecha") : order.confirmed ? "Cambiar fecha y franja" : "Confirmar fecha y franja",
    message: `${customer}. ${order.fixedDeliveryHours ? "Se avisará al cliente si cambia el día." : "Se avisará al cliente si cambian la fecha o la franja."}${order.fulfillment === "delivery" ? " Una fecha fuera del calendario habitual será una excepción solo para este pedido." : ""}`,
    extra: { date: order.date || fallbackDate },
  };
}

export function kitchenChangeMessage(order: KitchenOrder, action: string, extra: object) {
  if (action === "undo") return "Estado corregido. Los avisos ya enviados no se retiran.";
  const id = order.orderNum;
  if (action === "approve") return `${id} · Preparación autorizada. El cobro sigue pendiente.`;
  if (action === "confirm") {
    if (!hasValidKitchenProducts(order)) return `${id} · Fecha guardada. Falta revisar los productos.`;
    if (!order.paymentPending) return `${id} · Fecha confirmada. El pedido está en «Por preparar».`;
    return "allowUnpaid" in extra && extra.allowUnpaid === true
      ? `${id} · Fecha confirmada y preparación autorizada. El cobro sigue pendiente.`
      : `${id} · Fecha confirmada. Sigue en «Por revisar» hasta que se registre el pago o autorices la preparación.`;
  }
  return `${id}: ${action === "ready" ? "marcado como listo" : "cambio guardado"}.`;
}
export function handoffConfirmation(order: KitchenOrder): KitchenConfirmation {
  if (!order.paymentPending) return { order, action: "advance", title: "Confirmar entrega", message: `${order.orderNum} · ${order.customerName}. Puedes añadir una foto antes de marcar el pedido como entregado.` };
  return { order, action: "advance", title: "Entregar con pago pendiente", message: `${order.orderNum} · ${order.customerName}. El pedido sigue sin cobrar. Esta autorización permite ${order.status === 2 && order.fulfillment === "delivery" ? "enviarlo a reparto" : "entregarlo al cliente"}; el pago seguirá pendiente.`, extra: { allowUnpaid: true } };
}

export default function Confirmation({ value, busy, blocked = false, error, onClose, onConfirm }: {
  value: KitchenConfirmation; busy: boolean; blocked?: boolean; error?: string; onClose: () => void;
  onConfirm: (patch?: { date: string; timeSlot: TimeSlot | null; allowUnpaid: boolean } | { deliveryPhoto: string }) => void;
}) {
  const photo = useDeliveryPhoto();
  const delivering = value.action === "advance" && value.order.status === 3 && value.order.fulfillment === "delivery";
  const reviewing = value.action === "confirm";
  const approving = value.action === "approve";
  const [date, setDate] = useState(value.extra?.date || value.order.date || "");
  const [slot, setSlot] = useState<TimeSlot | null>(value.order.timeSlot ?? null);
  const [allowUnpaid, setAllowUnpaid] = useState(false);
  const productsValid = hasValidKitchenProducts(value.order);
  const unchanged = reviewing && value.order.confirmed && date === value.order.date && slot === (value.order.timeSlot ?? null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  const label = approving ? "Autorizar preparación"
    : delivering && photo.photo ? (value.order.paymentPending ? "Autorizar entrega con foto" : "Marcar entregado con foto")
    : delivering && !value.order.paymentPending ? "Marcar entregado"
    : !reviewing ? "Autorizar entrega"
    : allowUnpaid && !unchanged ? "Guardar y autorizar preparación"
    : value.order.confirmed ? "Guardar cambios"
    : value.order.paymentPending && productsValid ? "Solo confirmar fecha" : value.order.fixedDeliveryHours ? "Confirmar fecha" : "Confirmar fecha y franja";

  return <dialog ref={ref} className="kitchen-dialog" aria-labelledby="kitchen-confirm-title" onCancel={e => { if (busy) e.preventDefault(); else onClose(); }}>
    <h2 id="kitchen-confirm-title">{value.title}</h2><p>{value.message}</p>
    {error && <p role="alert">{error}</p>}
    {approving && <section className="kitchen-approval">
      <strong>Fecha confirmada · {value.order.date && shortDate(value.order.date)} · {value.order.fixedDeliveryHours || timeSlotLabel(value.order.timeSlot)}</strong>
      <p>Si autorizas, el pedido pasará a «Por preparar» y seguirá pendiente de cobro.</p>
    </section>}
    {reviewing && <section className="kitchen-confirm-fields">
      <label>Fecha de entrega<input type="date" value={date} onChange={e => { setDate(e.target.value); setAllowUnpaid(false); }} disabled={busy} /></label>
      {value.order.fixedDeliveryHours ? <strong>Horario fijo · {value.order.fixedDeliveryHours}</strong> : <TimeSlotPicker value={slot} onChange={next => { setSlot(next); setAllowUnpaid(false); }} confirmed />}
      {value.order.paymentPending && productsValid && !unchanged && <label className="kitchen-authorize">
        <input type="checkbox" checked={allowUnpaid} disabled={busy} onChange={e => setAllowUnpaid(e.target.checked)} />
        <span>Autorizar preparación antes de cobrar
          <small>{allowUnpaid ? "El pedido pasará a «Por preparar» y seguirá pendiente de cobro." : "El pedido quedará en «Por revisar» hasta que cobres o autorices la preparación."}</small>
        </span>
      </label>}
      {!productsValid && <p role="status">Revisa las cantidades y la clasificación de los productos antes de preparar.</p>}
    </section>}
    {delivering && <DeliveryPhotoPicker value={photo} busy={busy} />}
    <div className="kitchen-dialog-actions">
      <button disabled={busy} onClick={onClose}>{approving ? "Esperar pago" : "Volver"}</button>
      <button className="kitchen-primary" disabled={busy || blocked || photo.processing || photo.failed || unchanged || (reviewing && !validKitchenDate(date))} onClick={() => onConfirm(reviewing ? { date, timeSlot: slot, allowUnpaid } : delivering && photo.photo ? { deliveryPhoto: photo.photo } : undefined)}>{busy ? "Guardando…" : label}</button>
    </div>
  </dialog>;
}

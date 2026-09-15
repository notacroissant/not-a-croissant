"use client";
import { useEffect, useRef, useState } from "react";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import { validKitchenDate, type KitchenOrder } from "@/lib/kitchen";
import type { TimeSlot } from "@/lib/serviceSchedule";

export type KitchenConfirmation = { order: KitchenOrder; action: "confirm" | "advance"; title: string; message: string; extra?: { date?: string; allowUnpaid?: boolean } };

export default function Confirmation({ value, busy, onClose, onConfirm }: {
  value: KitchenConfirmation; busy: boolean; onClose: () => void;
  onConfirm: (patch?: { date: string; timeSlot: TimeSlot | null; allowUnpaid: boolean }) => void;
}) {
  const reviewing = value.action === "confirm";
  const [date, setDate] = useState(value.extra?.date || value.order.date || "");
  const [slot, setSlot] = useState<TimeSlot | null>(value.order.timeSlot ?? null);
  const [allowUnpaid, setAllowUnpaid] = useState(false);
  const productsValid = value.order.lines.length > 0 && value.order.lines.every(l => l.units !== null && l.kind !== "unknown");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  const label = !reviewing ? "Autorizar entrega" : !productsValid ? "Guardar fecha y franja" : value.order.paymentPending && !allowUnpaid ? "Confirmar fecha · esperar pago" : "Confirmar para preparar";

  return <dialog ref={ref} className="kitchen-dialog" aria-labelledby="kitchen-confirm-title" onCancel={e => { if (busy) e.preventDefault(); else onClose(); }}>
    <h2 id="kitchen-confirm-title">{value.title}</h2><p>{value.message}</p>
    {reviewing && <section className="kitchen-confirm-fields">
      <label>Fecha de entrega<input type="date" value={date} onChange={e => setDate(e.target.value)} disabled={busy} /></label>
      <TimeSlotPicker value={slot} onChange={setSlot} confirmed />
      {value.order.paymentPending && <label className="kitchen-authorize"><input type="checkbox" checked={allowUnpaid} disabled={busy || !productsValid} onChange={e => setAllowUnpaid(e.target.checked)} /><span>Preparar aunque el pago esté pendiente<small>Autoriza la preparación. El pedido seguirá pendiente de cobro.</small></span></label>}
      {!productsValid && <p role="status">Revisa las cantidades y la clasificación de los productos antes de preparar.</p>}
    </section>}
    <div className="kitchen-dialog-actions"><button disabled={busy} onClick={onClose}>Volver</button><button className="kitchen-primary" disabled={busy || (reviewing && !validKitchenDate(date))} onClick={() => onConfirm(reviewing ? { date, timeSlot: slot, allowUnpaid } : undefined)}>{busy ? "Guardando…" : label}</button></div>
  </dialog>;
}

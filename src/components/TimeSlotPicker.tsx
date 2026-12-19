"use client";
import { deliveryWindowLabel, isTimeSlot, timeSlotLabel, TIME_SLOTS, type DeliverySchedule, type TimeSlot } from "@/lib/serviceSchedule";

export default function TimeSlotPicker({ value, onChange, locale = "es", confirmed = false, deliverySchedule }: {
  value: TimeSlot | null; onChange: (slot: TimeSlot | null) => void; locale?: "es" | "en"; confirmed?: boolean;
  deliverySchedule?: Partial<DeliverySchedule>;
}) {
  if (deliverySchedule) return <div className="delivery-window" style={{ display: "grid", gap: 5, padding: "12px 14px", borderRadius: 12, background: "var(--cream-alt)" }}>
    <strong>{locale === "en" ? "Delivery window" : "Horario de entrega"}: {deliveryWindowLabel(deliverySchedule, locale)}</strong>
    <small>{locale === "en" ? "We deliver only during this window. Please make sure someone is available to receive your order and keep your phone nearby." : "Solo entregamos dentro de este horario. Asegúrate de que alguien pueda recibir el pedido durante toda la franja y ten el teléfono a mano."}</small>
  </div>;
  const label = locale === "en" ? confirmed ? "Agreed time of day" : "Preferred time of day" : confirmed ? "Franja acordada" : "Franja preferida";
  return <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 650, flex: "none" }}>{label}
    <select className="field" value={value ?? ""} onChange={e => onChange(isTimeSlot(e.target.value) ? e.target.value : null)} style={{ minHeight: 46 }}>
      <option value="">{timeSlotLabel(null, locale)}</option>
      {TIME_SLOTS.map(slot => <option key={slot} value={slot}>{timeSlotLabel(slot, locale)}</option>)}
    </select>
    {!confirmed && <small style={{ fontWeight: 400, color: "var(--text-faint)" }}>{locale === "en" ? "We will confirm the time with you. New York time." : "Confirmaremos el horario contigo. Hora de Nueva York."}</small>}
  </label>;
}

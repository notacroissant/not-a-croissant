"use client";
import { fourWeeklyDates, prepaidDateLabel } from "@/lib/prepaidPlan";
import { fmtCents } from "@/lib/format";

export default function PrepaidPlanFields({ active, onToggle, date, total, amount, onAmount, paidAt, onPaidAt }: {
  active: boolean; onToggle: (value: boolean) => void; date: string; total: number;
  amount: string; onAmount: (value: string) => void; paidAt: string; onPaidAt: (value: string) => void;
}) {
  let dates: string[] = [];
  try { dates = fourWeeklyDates(date); } catch { /* Date input may be incomplete while editing. */ }
  return <section aria-label="Paquete de cuatro entregas" className="card" style={{ padding: 14, display: "grid", gap: 12 }}>
    <label style={{ display: "flex", gap: 10, alignItems: "center", minHeight: 44, fontWeight: 700 }}>
      <input type="checkbox" checked={active} onChange={e => onToggle(e.target.checked)} />
      Cuatro entregas semanales · un solo pago
    </label>
    {active && <>
      <p style={{ margin: 0, fontSize: 13 }}>Los productos elegidos se repiten cada semana. Son cuatro entregas exactas, no un mes ni una renovación automática. Cada entrega incluye su envío, si corresponde.</p>
      {dates.length ? <ol style={{ margin: 0, paddingLeft: 22, display: "grid", gap: 8 }}>{dates.map(d => <li key={d}>{prepaidDateLabel(d)} · {fmtCents(total)}</li>)}</ol> : <p role="alert">Selecciona una primera fecha válida.</p>}
      <strong>Total de las cuatro entregas: {fmtCents(total * 4)}</strong>
      <label style={{ display: "grid", gap: 5 }}>Importe del pago recibido ($)
        <input className="field" inputMode="decimal" value={amount} onChange={e => onAmount(e.target.value)} placeholder="Ej. 120.00" />
      </label>
      <label style={{ display: "grid", gap: 5 }}>Fecha y hora del cobro · Nueva York
        <input className="field" style={{ minWidth: 0, width: "100%" }} type="datetime-local" value={paidAt} onChange={e => onPaidAt(e.target.value)} />
      </label>
      <p style={{ margin: 0, fontSize: 12 }}>Confirma abajo que recibiste el pago completo. Si el importe no coincide, se debe revisar antes de guardar: la diferencia nunca se convierte en propina.</p>
    </>}
  </section>;
}

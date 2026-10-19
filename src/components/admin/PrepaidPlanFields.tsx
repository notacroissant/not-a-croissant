"use client";
import { fourWeeklyDates, prepaidDateLabel, MAX_PREPAID_DELIVERIES } from "@/lib/prepaidPlan";
import { fmtCents } from "@/lib/format";

export default function PrepaidPlanFields({ active, onToggle, weeks, onWeeks, date, total, amount, onAmount, paidAt, onPaidAt, dateLocked = false }: {
  dateLocked?: boolean;
  weeks: number; onWeeks: (value: number) => void;
  active: boolean; onToggle: (value: boolean) => void; date: string; total: number;
  amount: string; onAmount: (value: string) => void; paidAt: string; onPaidAt: (value: string) => void;
}) {
  let dates: string[] = [];
  try { dates = fourWeeklyDates(date, weeks); } catch { /* Date input may be incomplete while editing. */ }
  return <section aria-label="Paquete de entregas semanales" className="card" style={{ padding: 14, display: "grid", gap: 12 }}>
    <label style={{ display: "flex", gap: 10, alignItems: "center", minHeight: 44, fontWeight: 700 }}>
      <input type="checkbox" checked={active} onChange={e => onToggle(e.target.checked)} />
      Repetir cada semana · un solo pago
    </label>
    {active && <>
      <p style={{ margin: 0, fontSize: 13 }}>Los productos elegidos se repiten cada semana. Elige cuántas semanas quieres cubrir, incluida la primera entrega. No se renueva automáticamente. Cada entrega incluye su envío, si corresponde.</p>
      <label style={{ display: "grid", gap: 5 }}>Número de semanas (incluye la primera)
        <input className="field" type="number" inputMode="numeric" min={1} max={MAX_PREPAID_DELIVERIES} step={1} value={Number.isNaN(weeks) ? "" : weeks} onChange={e => onWeeks(e.target.value === "" ? NaN : Number(e.target.value))} />
      </label>
      {dates.length ? <ol style={{ margin: 0, paddingLeft: 22, display: "grid", gap: 8 }}>{dates.map(d => <li key={d}>{prepaidDateLabel(d)} · {fmtCents(total)}</li>)}</ol> : <p role="alert">Selecciona una primera fecha válida.</p>}
      <strong>Total de {dates.length} entregas: {fmtCents(total * dates.length)}</strong>
      <label style={{ display: "grid", gap: 5 }}>Importe del pago recibido ($)
        <input className="field" inputMode="decimal" value={amount} onChange={e => onAmount(e.target.value)} placeholder="Ej. 120.00" />
      </label>
      <label style={{ display: "grid", gap: 5 }}>Fecha y hora del cobro · Nueva York
        <input className="field" style={{ minWidth: 0, width: "100%" }} type="datetime-local" value={paidAt} disabled={dateLocked} onChange={e => onPaidAt(e.target.value)} />
      </label>
      <p style={{ margin: 0, fontSize: 12 }}>Confirma abajo que recibiste el pago completo. Si el importe no coincide, se debe revisar antes de guardar: la diferencia nunca se convierte en propina.</p>
    </>}
  </section>;
}

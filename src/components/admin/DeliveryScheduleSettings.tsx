"use client";
import { useEffect, useState } from "react";
import { useStoreConfig } from "@/components/useStoreConfig";
import { deliveryDaysLabel, validServiceDate } from "@/lib/serviceSchedule";

export default function DeliveryScheduleSettings({ onSave }: { onSave: (patch: Record<string, unknown>) => Promise<boolean> }) {
  const store = useStoreConfig();
  const signature = JSON.stringify([store.deliveryDays, store.deliveryExceptions]);
  const [days, setDays] = useState<number[]>([0, 6]);
  const [exceptions, setExceptions] = useState<Record<string, boolean>>({});
  const [date, setDate] = useState("");
  const [open, setOpen] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!dirty && !store.loading && !store.error) { setDays(store.deliveryDays); setExceptions(store.deliveryExceptions); }
  }, [signature, store.loading, store.error, dirty]);
  const changed = () => { setDirty(true); setMessage(""); };
  async function save() {
    setBusy(true); setMessage("");
    try {
      if (await onSave({ deliveryDays: days, deliveryExceptions: exceptions })) { setDirty(false); setMessage("Calendario de reparto guardado."); }
      else setMessage("No se pudo guardar. Revisa la conexión y vuelve a intentarlo.");
    } finally { setBusy(false); }
  }
  return <section className="card" id="reparto" style={{ padding: 18, display: "grid", gap: 14 }}>
    <h2 style={{ fontSize: 21 }}>Días y franjas de reparto</h2>
    <p style={{ fontSize: 13, lineHeight: 1.5 }}>Reparto habitual: {deliveryDaysLabel({ deliveryDays: days, deliveryExceptions: exceptions })}. El cliente puede elegir por la mañana o al mediodía; confirmas la franja en cada pedido.</p>
    <fieldset disabled={busy || store.loading || store.error} style={{ border: 0, padding: 0, display: "grid", gap: 14 }}>
      <legend style={{ fontWeight: 700, marginBottom: 8 }}>Días habituales</legend>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {[1, 2, 3, 4, 5, 6, 0].map(day => <label key={day} className="btn" style={{ minHeight: 44, padding: 10, border: "1px solid var(--line)", display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={days.includes(day)} onChange={() => { changed(); setDays(current => current.includes(day) ? current.filter(d => d !== day) : [...current, day].sort()); }} />{["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"][day]}</label>)}
      </div>
      <strong>Excepciones por fecha</strong>
      <p style={{ fontSize: 13 }}>Habilita un reparto especial entre semana o cierra un día habitual. Los días cerrados del obrador y el cupo de producción siguen aplicándose.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "end" }}>
        <label style={{ flex: "1 1 150px" }}>Fecha<input type="date" className="field" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label style={{ flex: "1 1 180px" }}>Excepción<select className="field" value={String(open)} onChange={e => setOpen(e.target.value === "true")}><option value="true">Habilitar reparto</option><option value="false">Sin reparto</option></select></label>
        <button type="button" className="btn" disabled={!validServiceDate(date) || Object.keys(exceptions).length >= 100 && !(date in exceptions)} onClick={() => { changed(); setExceptions(current => ({ ...current, [date]: open })); setDate(""); }} style={{ padding: 12 }}>Añadir fecha</button>
      </div>
      {Object.keys(exceptions).length > 0 && <ul style={{ listStyle: "none", padding: 0, maxHeight: 250, overflowY: "auto" }}>{Object.entries(exceptions).sort(([a], [b]) => a.localeCompare(b)).map(([day, enabled]) => <li key={day} style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid var(--line)", fontSize: 13 }}><span><b>{day}</b> · {enabled ? "Reparto habilitado" : "Sin reparto"}</span><button type="button" className="btn" aria-label={`Quitar excepción ${day}`} style={{ minHeight: 44, padding: 10 }} onClick={() => { changed(); setExceptions(current => { const next = { ...current }; delete next[day]; return next; }); }}>Quitar</button></li>)}</ul>}
      <p style={{ fontSize: 12, color: "var(--text-faint)" }}>Para una excepción de un solo pedido, puedes acordar otra fecha desde su gestión sin abrir ese día a toda la tienda. Los pedidos existentes conservan su fecha.</p>
      <button type="button" className="btn btn-primary" disabled={!dirty || busy} onClick={() => void save()} style={{ padding: 13 }}>{busy ? "Guardando…" : "Guardar calendario de reparto"}</button>
    </fieldset>
    {(message || store.error) && <p role="status" style={{ fontSize: 13 }}>{message || "No se pudo cargar el calendario. Recarga la página antes de editarlo."}</p>}
  </section>;
}

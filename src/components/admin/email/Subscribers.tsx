"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/ui/Icon";
import Sheet from "@/components/ui/Sheet";
import type { SubscriberRow, SubscribersPage } from "@/lib/newsletter";
import { emailDate } from "./emailDates";
import { errorMessage, type EmailRequest } from "./emailClient";
import styles from "./EmailWorkspace.module.css";

export type SubscriberListResponse = SubscribersPage;
const STATUS = { active: "Activo", pending: "Pendiente de confirmar", unsubscribed: "De baja", suppressed: "Bloqueado para campañas" };

export default function Subscribers({ request, visible, onChanged }: { request: EmailRequest; visible: boolean; onChanged: () => void }) {
  const [status, setStatus] = useState("all"), [locale, setLocale] = useState("all"), [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [data, setData] = useState<SubscriberListResponse | null>(null);
  const [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [revision, setRevision] = useState(0), [selected, setSelected] = useState<SubscriberRow | null>(null);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const working = useRef(false);
  const cursor = cursors[cursors.length - 1];
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim().toLowerCase()); setCursors([null]); }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    setLoading(true); setError("");
    const params = new URLSearchParams({ status, locale, q: query, limit: "25", ...(cursor ? { cursor } : {}) });
    void request<SubscriberListResponse>(`/api/admin/email/subscribers?${params}`, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(reason => { if (!controller.signal.aborted) { setError(errorMessage(reason)); setData(null); } }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request, visible, status, locale, query, cursor, revision]);

  async function unsubscribe() {
    if (!selected || working.current) return;
    working.current = true; setBusy(true); setError("");
    try {
      await request("/api/admin/email/subscribers", { body: { action: "unsubscribe", id: selected.id } });
      setNotice(`${selected.email} está de baja de las campañas.`);
      setSelected(null); setRevision(value => value + 1); onChanged();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { working.current = false; setBusy(false); }
  }

  return <div className={styles.stack}>
    <header className={styles.sectionHead}><div><h3>Tu comunidad, con permiso</h3><p>Comprar no añade a nadie a esta lista. Las altas nuevas se confirman desde el correo.</p></div><button className={styles.button} onClick={() => setRevision(value => value + 1)} disabled={loading}>Actualizar</button></header>
    {data && <div className={styles.countSummary} aria-label="Resumen de suscriptores">
      <span><strong>{data.countsComplete ? "" : "≥ "}{data.counts.active}</strong> activos</span><span><strong>{data.countsComplete ? "" : "≥ "}{data.counts.pending}</strong> por confirmar</span><span><strong>{data.countsComplete ? "" : "≥ "}{data.counts.unsubscribed}</strong> bajas</span><span><strong>{data.countsComplete ? "" : "≥ "}{data.counts.suppressed}</strong> bloqueados</span>
    </div>}
    {data && !data.countsComplete && <p className={styles.notice}>Estos recuentos son parciales; la lista se puede seguir recorriendo. No representan el total completo.</p>}
    <div className={styles.filters}>
      <label className={`${styles.field} ${styles.search}`}>Buscar por inicio de email<input type="search" placeholder="Por ejemplo: sofia" value={search} onChange={event => setSearch(event.target.value)} maxLength={200} /></label>
      <label className={styles.field}>Estado<select value={status} onChange={event => { setStatus(event.target.value); setCursors([null]); }}><option value="all">Todos</option><option value="active">Activos</option><option value="pending">Por confirmar</option><option value="unsubscribed">Bajas</option><option value="suppressed">Bloqueados</option></select></label>
      <label className={styles.field}>Idioma<select value={locale} onChange={event => { setLocale(event.target.value); setCursors([null]); }}><option value="all">Todos</option><option value="es">Español</option><option value="en">English</option></select></label>
    </div>
    {notice && <p className={styles.success} role="status">{notice}</p>}
    {error && !selected && <p className={styles.error} role="alert">{error}</p>}
    {loading && <p className={styles.hint} role="status">Actualizando suscriptores…</p>}
    {data && <>
      {data.rows.length ? <ul className={styles.records}>{data.rows.map(row => <li className={styles.record} key={row.id}><div>
        <h4>{row.email}</h4><div className={styles.recordMeta}><span className={styles.badge} data-tone={row.status === "active" ? "good" : row.status === "pending" ? "warn" : ""}>{STATUS[row.status]}</span><small>{row.locale === "en" ? "English" : "Español"}</small></div>
        <p>{row.confirmedAt ? `Confirmado: ${emailDate(row.confirmedAt)}` : row.legacy ? "Alta anterior · sin confirmación registrada" : `Alta: ${emailDate(row.createdAt)}`}</p>
        {row.unsubscribedAt && <p>Baja: {emailDate(row.unsubscribedAt)}</p>}
        {row.suppressionReason && <p>Excluido de nuevos envíos por seguridad de la lista.</p>}
      </div><div className={styles.actions}>{["active", "pending"].includes(row.status) && <button className={`${styles.button} ${styles.smallButton}`} disabled={loading} onClick={() => { setError(""); setSelected(row); }}>Dar de baja</button>}</div></li>)}</ul>
        : <div className={styles.empty}><Icon name="user" size={28} /><h3>{data.nextCursor || cursors.length > 1 ? "No hay coincidencias en esta página" : "No hay suscriptores con estos filtros"}</h3><p>{data.nextCursor ? "Continúa con Siguiente para consultar el resto de la lista." : "Las nuevas altas aparecerán aquí. Las bajas y las direcciones bloqueadas se conservan para respetar su exclusión."}</p></div>}
      {(cursors.length > 1 || data.nextCursor) && <div className={styles.pagination}><button className={styles.button} disabled={loading || cursors.length === 1} onClick={() => setCursors(previous => previous.slice(0, -1))}>Anterior</button><span>Página {cursors.length}</span><button className={styles.button} disabled={loading || !data.nextCursor} onClick={() => data.nextCursor && setCursors(previous => [...previous, data.nextCursor])}>Siguiente</button></div>}
    </>}
    <Sheet open={!!selected} onClose={() => { if (!working.current) { setSelected(null); setError(""); } }} title="Dar de baja de las campañas" footer={<div className={`${styles.workspace} ${styles.actions}`}><button className={styles.button} disabled={busy} onClick={() => setSelected(null)}>Volver</button><button className={styles.danger} disabled={busy} onClick={() => void unsubscribe()}>{busy ? "Guardando baja…" : "Confirmar baja"}</button></div>}>
      <div className={`${styles.workspace} ${styles.review}`}><p><strong>{selected?.email}</strong> dejará de recibir campañas de marketing. Los correos relacionados con sus pedidos seguirán funcionando.</p><p className={styles.hint}>La baja se conserva en la lista. Esta acción no elimina su cuenta ni sus pedidos.</p>{error && <p className={styles.error} role="alert">{error}</p>}</div>
    </Sheet>
  </div>;
}

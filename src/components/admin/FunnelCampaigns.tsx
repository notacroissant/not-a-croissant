"use client";
import { useId, useState, type FormEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { CAMPAIGN_SOURCES, FUNNEL_SOURCE_LABELS, MAX_CAMPAIGNS, campaignLink, type CampaignSource, type FunnelCampaign, type FunnelReport } from "@/lib/funnel";
import { funnelPercent } from "@/lib/funnelReport";
import styles from "./ConversionFunnel.module.css";

const searchText = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function localizedLink(campaign: FunnelCampaign, language: "es" | "en") {
  const url = new URL(campaignLink(campaign));
  url.searchParams.set("lang", language);
  return url.toString();
}

export default function FunnelCampaigns({ campaigns, onCreated }: { campaigns: FunnelReport["campaigns"]; onCreated: (campaign: FunnelCampaign) => void }) {
  const { getToken } = useAuth();
  const formId = useId();
  const [name, setName] = useState(""), [source, setSource] = useState<CampaignSource>("instagram");
  const [landing, setLanding] = useState<"/" | "/app">("/app"), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<FunnelCampaign | null>(null);
  const [formOpen, setFormOpen] = useState(false), [language, setLanguage] = useState<"es" | "en">("es");
  const [query, setQuery] = useState(""), [channel, setChannel] = useState<CampaignSource | "all">("all");
  const [sort, setSort] = useState<"recent" | "visits" | "paid">("recent");
  const matching = campaigns.filter(c => (channel === "all" || c.source === channel) && searchText(c.name).includes(searchText(query.trim())))
    .toSorted((a, b) => (sort === "visits" ? b.counts.visit - a.counts.visit : sort === "paid" ? b.counts.paid - a.counts.paid : b.createdAt - a.createdAt) || b.createdAt - a.createdAt);
  async function create(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Inicia sesión para crear un enlace.");
      const response = await fetch("/api/admin/analytics/campaigns", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ name, source, landing }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo crear el enlace. Actualiza el panel antes de volver a intentarlo.");
      onCreated(data.campaign); setSelected(data.campaign); setName(""); setFormOpen(false); setNotice("Enlace creado. Cópialo y úsalo en la publicación o en tu QR.");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo crear el enlace. Actualiza el panel antes de volver a intentarlo."); }
    finally { setBusy(false); }
  }
  async function copy(campaign: FunnelCampaign) {
    setSelected(campaign); setNotice("");
    try { await navigator.clipboard.writeText(localizedLink(campaign, language)); setNotice(`Enlace de «${campaign.name}» copiado en ${language === "es" ? "español" : "inglés"}.`); }
    catch { setNotice("Selecciona y copia el enlace que aparece abajo."); }
  }
  return <div>
    <div className={styles.sectionHead}><div><h3>¿Qué campaña trae pedidos?</h3><p className={styles.muted}>{campaigns.length} / {MAX_CAMPAIGNS} enlaces guardados</p></div><button type="button" className={`${styles.button} ${styles.primary}`} aria-expanded={formOpen} aria-controls={formId} onClick={() => setFormOpen(open => !open)}>{formOpen ? "Cerrar formulario" : "Crear enlace"}</button></div>
    <p className={styles.muted}>Usa un enlace distinto para Marketplace, la bio de Instagram, una publicación o un QR. Aquí compararás las sesiones que llegan y las que alcanzan un pedido o un pago.</p>
    <div className={styles.formPanel} hidden={!formOpen} id={formId}><form className={styles.form} onSubmit={create}>
      <label className={styles.field}>Nombre de la campaña<input className={styles.input} value={name} onChange={e => setName(e.target.value)} placeholder="Instagram · bio de octubre" minLength={2} maxLength={64} required disabled={busy} /></label>
      <label className={styles.field}>Canal<select className={styles.input} value={source} onChange={e => setSource(e.target.value as CampaignSource)} disabled={busy}>{CAMPAIGN_SOURCES.map(s => <option key={s} value={s}>{FUNNEL_SOURCE_LABELS[s]}</option>)}</select></label>
      <label className={styles.field}>Destino<select className={styles.input} value={landing} onChange={e => setLanding(e.target.value as "/" | "/app")} disabled={busy}><option value="/app">Tienda</option><option value="/">Inicio</option></select></label>
      <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy || campaigns.length >= MAX_CAMPAIGNS}>{busy ? "Guardando…" : "Guardar enlace"}</button>
    </form>
    <p className={styles.muted}>El nombre solo se ve en este panel. Usa una etiqueta como “Marketplace · Sofía”, sin datos de clientes. Podrás reutilizar el enlace en español o inglés.</p>
    {campaigns.length >= MAX_CAMPAIGNS && <p role="status" className={styles.notice}>Has alcanzado el límite de enlaces. Puedes seguir copiando y reutilizando los que ya tienes.</p>}</div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {notice && <p role="status" className={styles.muted}>{notice}</p>}
    {selected && <div className={styles.linkResult}><p><strong>{selected.name}</strong> · {selected.landing === "/app" ? "Tienda" : "Inicio"}</p><label className={styles.field}>Enlace para compartir<input readOnly className={styles.input} value={localizedLink(selected, language)} onFocus={e => e.target.select()} /></label><div className={styles.linkControls}><label className={styles.field}>Idioma del enlace<select className={styles.input} value={language} onChange={e => { setLanguage(e.target.value as "es" | "en"); setNotice(""); }}><option value="es">Español</option><option value="en">English</option></select></label><button type="button" className={styles.button} onClick={() => void copy(selected)}>Copiar enlace</button></div></div>}
    {!campaigns.length ? <div className={styles.emptyState}><strong>Cada publicación puede tener su propio enlace.</strong><p>Todavía no hay campañas. Crea tu primer enlace y úsalo en una publicación para empezar a medirla. Un enlace normal de la tienda no distingue ese anuncio de otras visitas del mismo canal.</p><button type="button" className={styles.button} onClick={() => setFormOpen(true)}>Preparar mi primer enlace</button></div> : <>
      <div className={styles.campaignFilters}><label className={styles.field}>Buscar campaña<input className={styles.input} type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Nombre de la publicación o campaña" /></label><label className={styles.field}>Filtrar por canal<select className={styles.input} value={channel} onChange={e => setChannel(e.target.value as CampaignSource | "all")}><option value="all">Todos los canales</option>{CAMPAIGN_SOURCES.map(s => <option key={s} value={s}>{FUNNEL_SOURCE_LABELS[s]}</option>)}</select></label><label className={styles.field}>Ordenar campañas<select className={styles.input} value={sort} onChange={e => setSort(e.target.value as "recent" | "visits" | "paid")}><option value="recent">Más recientes</option><option value="visits">Más sesiones</option><option value="paid">Más sesiones con pago</option></select></label></div>
      <p className={styles.muted} role="status">{matching.length} de {campaigns.length} campañas · resultados del período seleccionado</p>
      {!matching.length ? <div className={styles.emptyState}><p>No hay campañas que coincidan con esos filtros.</p><button type="button" className={styles.button} onClick={() => { setQuery(""); setChannel("all"); }}>Quitar filtros</button></div> : <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Resultados por campaña; desplaza horizontalmente para ver todas las columnas"><table className={`${styles.table} ${styles.responsiveTable}`}>
      <caption className={styles.srOnly}>Sesiones medidas por campaña en el período seleccionado</caption>
      <thead><tr><th scope="col">Campaña</th><th scope="col">Sesiones</th><th scope="col">Con pedido</th><th scope="col">Con pago</th><th scope="col">Conversión</th><th scope="col">Enlace</th></tr></thead>
      <tbody>{matching.map(c => <tr key={c.id}><th scope="row"><span className={styles.campaignName}>{c.name}</span><span className={styles.campaignMeta}>{FUNNEL_SOURCE_LABELS[c.source]} · {c.landing === "/app" ? "Tienda" : "Inicio"}</span></th><td>{c.counts.visit}</td><td>{c.counts.order}</td><td>{c.counts.paid}</td><td>{funnelPercent(c.counts.paid, c.counts.visit)}</td><td><button type="button" className={styles.button} onClick={() => void copy(c)} aria-label={`Copiar enlace de ${c.name}`}>Copiar</button></td></tr>)}</tbody>
    </table></div>}</>}
    <p className={styles.muted}>La campaña se fija al empezar la sesión, después de aceptar la medición. No recupera visitas anteriores ni cuenta todos los clics. Una compra puede confirmarse más tarde; el resultado no indica rentabilidad publicitaria.</p>
  </div>;
}

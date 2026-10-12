"use client";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { CAMPAIGN_SOURCES, FUNNEL_SOURCE_LABELS, MAX_CAMPAIGNS, campaignLink, type CampaignSource, type FunnelCampaign, type FunnelReport } from "@/lib/funnel";
import { funnelPercent } from "@/lib/funnelReport";
import styles from "./ConversionFunnel.module.css";

export default function FunnelCampaigns({ campaigns, onCreated }: { campaigns: FunnelReport["campaigns"]; onCreated: (campaign: FunnelCampaign) => void }) {
  const { getToken } = useAuth();
  const [name, setName] = useState(""), [source, setSource] = useState<CampaignSource>("instagram");
  const [landing, setLanding] = useState<"/" | "/app">("/app"), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<FunnelCampaign | null>(null);
  async function create(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Inicia sesión para crear un enlace.");
      const response = await fetch("/api/admin/analytics/campaigns", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ name, source, landing }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo crear el enlace. Actualiza el panel antes de volver a intentarlo.");
      onCreated(data.campaign); setSelected(data.campaign); setName(""); setNotice("Enlace creado. Cópialo y úsalo en la publicación o en tu QR.");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo crear el enlace. Actualiza el panel antes de volver a intentarlo."); }
    finally { setBusy(false); }
  }
  async function copy(campaign: FunnelCampaign) {
    setSelected(campaign); setNotice("");
    try { await navigator.clipboard.writeText(campaignLink(campaign)); setNotice(`Enlace de «${campaign.name}» copiado.`); }
    catch { setNotice("Selecciona y copia el enlace que aparece abajo."); }
  }
  return <div className={styles.section}>
    <div className={styles.sectionHead}><h3>¿Qué campaña trae pedidos?</h3><span className={styles.muted}>{campaigns.length} / {MAX_CAMPAIGNS} enlaces</span></div>
    <p className={styles.muted}>Crea un enlace distinto para la bio, una publicación, un QR o un socio. Verás las sesiones y compras medidas de cada uno en el período seleccionado.</p>
    <form className={styles.form} onSubmit={create}>
      <label className={styles.field}>Nombre de la campaña<input className={styles.input} value={name} onChange={e => setName(e.target.value)} placeholder="Instagram · bio de octubre" minLength={2} maxLength={64} required disabled={busy} /></label>
      <label className={styles.field}>Canal<select className={styles.input} value={source} onChange={e => setSource(e.target.value as CampaignSource)} disabled={busy}>{CAMPAIGN_SOURCES.map(s => <option key={s} value={s}>{FUNNEL_SOURCE_LABELS[s]}</option>)}</select></label>
      <label className={styles.field}>Destino<select className={styles.input} value={landing} onChange={e => setLanding(e.target.value as "/" | "/app")} disabled={busy}><option value="/app">Tienda</option><option value="/">Inicio</option></select></label>
      <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={busy || campaigns.length >= MAX_CAMPAIGNS}>{busy ? "Creando…" : "Crear enlace"}</button>
    </form>
    <p className={styles.muted}>El nombre es interno: usa etiquetas de campañas, sin datos personales. El enlace público lleva un identificador aleatorio. Puedes reutilizarlo.</p>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {notice && <p role="status" className={styles.muted}>{notice}</p>}
    {selected && <div className={styles.linkResult}><p><strong>{selected.name}</strong> · {selected.landing === "/app" ? "Tienda" : "Inicio"}</p><label className={styles.field}>Enlace para compartir<input readOnly className={styles.input} value={campaignLink(selected)} onFocus={e => e.target.select()} /></label><button type="button" className={styles.button} style={{ marginTop: 10 }} onClick={() => void copy(selected)}>Copiar enlace</button></div>}
    {!campaigns.length ? <p className={styles.empty}>Todavía no hay campañas. Crea tu primer enlace y úsalo en una publicación para empezar a medirla.</p> : <div className={styles.tableWrap}><table className={styles.table}>
      <thead><tr><th scope="col">Campaña</th><th scope="col">Sesiones</th><th scope="col">Con pedido</th><th scope="col">Con pago</th><th scope="col">Conversión</th><th scope="col">Enlace</th></tr></thead>
      <tbody>{campaigns.map(c => <tr key={c.id}><th scope="row"><span className={styles.campaignName}>{c.name}</span><span className={styles.campaignMeta}>{FUNNEL_SOURCE_LABELS[c.source]} · {c.landing === "/app" ? "Tienda" : "Inicio"}</span></th><td>{c.counts.visit}</td><td>{c.counts.order}</td><td>{c.counts.paid}</td><td>{funnelPercent(c.counts.paid, c.counts.visit)}</td><td><button type="button" className={styles.button} onClick={() => void copy(c)} aria-label={`Copiar enlace de ${c.name}`}>Copiar</button></td></tr>)}</tbody>
    </table></div>}
    <p className={styles.muted}>La campaña se fija al empezar la sesión, después de aceptar la medición. No recupera visitas anteriores ni cuenta todos los clics. Una compra puede confirmarse más tarde; el resultado no indica rentabilidad publicitaria.</p>
  </div>;
}

"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/context/AuthContext";
import Icon from "@/components/ui/Icon";
import type { CorreosActions } from "../CorreosTab";
import { PANEL_NAVIGATION_EVENT } from "@/lib/panelNav";
import { CAMPAIGN_STATUS_LABELS, type CampaignListResponse } from "@/lib/emailCampaign";
import Campaigns from "./Campaigns";
import Subscribers, { type SubscriberListResponse } from "./Subscribers";
import { audienceLabel, statusTone } from "./CampaignDetail";
import { emailDate } from "./emailDates";
import { errorMessage, useEmailRequest } from "./emailClient";
import styles from "./EmailWorkspace.module.css";

const CorreosTab = dynamic(() => import("../CorreosTab"), { loading: () => <p role="status">Cargando correos automáticos…</p> });
type View = "resumen" | "campanas" | "suscriptores" | "automaticos";
const VIEWS: { key: View; label: string }[] = [{ key: "resumen", label: "Resumen" }, { key: "campanas", label: "Campañas" }, { key: "suscriptores", label: "Suscriptores" }, { key: "automaticos", label: "Automáticos" }];
const validView = (value: string): View => VIEWS.some(view => view.key === value) ? value as View : "resumen";

export default function EmailWorkspace({ correosActions }: { correosActions: CorreosActions }) {
  const { getToken } = useAuth();
  const request = useEmailRequest(getToken);
  const [view, setView] = useState<View>("resumen");
  const [visited, setVisited] = useState<Set<View>>(new Set(["resumen", "campanas"]));
  const [response, setResponse] = useState<CampaignListResponse | null>(null);
  const [subscribers, setSubscribers] = useState<SubscriberListResponse | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [subscribersError, setSubscribersError] = useState("");
  const [revision, setRevision] = useState(0), [newDraftNonce, setNewDraftNonce] = useState(0), [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    function restore() {
      const next = validView(window.location.hash.slice(1));
      setView(next); setVisited(previous => new Set([...previous, next]));
    }
    restore(); window.addEventListener("hashchange", restore); window.addEventListener("popstate", restore); window.addEventListener(PANEL_NAVIGATION_EVENT, restore);
    return () => { window.removeEventListener("hashchange", restore); window.removeEventListener("popstate", restore); window.removeEventListener(PANEL_NAVIGATION_EVENT, restore); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setSubscribersError("");
    void Promise.allSettled([
      request<CampaignListResponse>("/api/admin/email/campaigns", { signal: controller.signal }),
      request<SubscriberListResponse>("/api/admin/email/subscribers?limit=1", { signal: controller.signal }),
    ]).then(([campaigns, list]) => {
      if (controller.signal.aborted) return;
      if (campaigns.status === "fulfilled") setResponse(campaigns.value);
      else { setResponse(null); setError(errorMessage(campaigns.reason)); }
      if (list.status === "fulfilled") setSubscribers(list.value);
      else { setSubscribers(null); setSubscribersError(errorMessage(list.reason)); }
      setLoading(false);
    });
    return () => controller.abort();
  }, [request, revision]);
  function selectView(next: View) {
    setView(next); setVisited(previous => new Set([...previous, next]));
    const url = new URL(window.location.href); url.hash = next === "resumen" ? "" : next;
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new Event(PANEL_NAVIGATION_EVENT));
  }
  function createCampaign() { selectView("campanas"); setNewDraftNonce(value => value + 1); }
  const stats = response?.overview.stats;
  const activeCampaigns = response?.campaigns.filter(campaign => ["scheduled", "preparing", "sending", "paused", "attention"].includes(campaign.status)) ?? [];
  const health = response?.health;

  return <section className={styles.workspace} aria-label="Centro de email">
    <header className={styles.heading}><div><span className={styles.eyebrow}>NOT · CONVERSACIONES QUE CONTINÚAN</span><h2>Tu comunidad, al día.</h2><p>Prepara novedades en dos idiomas, cuida tu lista y revisa cada envío desde el mismo lugar.</p></div><div className={styles.actions}><button className={styles.button} disabled={loading} onClick={refresh}>{loading ? "Actualizando…" : "Actualizar"}</button><button className={styles.primary} onClick={createCampaign}><Icon name="plus" size={15} />Nueva campaña</button></div></header>
    <nav className={styles.tabs} aria-label="Vistas de email">{VIEWS.map(item => <button key={item.key} aria-current={view === item.key ? "page" : undefined} onClick={() => selectView(item.key)}>{item.label}</button>)}</nav>
    {(view === "resumen" || view === "campanas") && error && <p className={styles.error} role="alert">{error} Usa Actualizar para volver a consultar.</p>}
    <div hidden={view !== "resumen"} className={`${styles.view} ${styles.stack}`}>
      <div className={styles.metrics}>
        <div className={styles.mainMetric}><span>Suscriptores activos</span><strong>{subscribers ? `${subscribers.countsComplete ? "" : "≥ "}${subscribers.counts.active.toLocaleString("es-US")}` : "—"}</strong><small>{subscribers ? `${subscribers.activeByLocale.es} español · ${subscribers.activeByLocale.en} inglés${subscribers.countsComplete ? "" : " · recuento parcial"}` : "Pendiente de consultar la lista"}</small></div>
        <div className={styles.metric}><span>Campañas pendientes</span><strong>{response ? `${response.overview.countsComplete ? "" : "≥ "}${response.overview.activeCampaigns}` : "—"}</strong><small>Programadas, en curso, pausadas o por revisar</small></div>
        <div className={styles.metric}><span>Correos aceptados</span><strong>{stats ? stats.sent.toLocaleString("es-US") : "—"}</strong><small>El proveedor confirmó que los recibió para enviarlos</small></div>
        <div className={styles.metric}><span>Entregas confirmadas</span><strong>{stats ? stats.delivered.toLocaleString("es-US") : "—"}</strong><small>Incluidas dentro de los aceptados</small></div>
      </div>
      {subscribersError && <p className={styles.error} role="alert">No se pudo consultar la lista de suscriptores. {subscribersError}</p>}
      {response && !response.overview.countsComplete && <p className={styles.notice}>El resumen de campañas es parcial. Los resultados completos de cada campaña están en su detalle.</p>}
      <div className={styles.grid}>
        <section className={styles.card}><div className={styles.sectionHead}><div><span className={styles.eyebrow}>SIGUIENTE PASO</span><h3>{activeCampaigns.length ? "Campañas que siguen en marcha" : "Dales una buena razón para volver"}</h3></div></div>
          {activeCampaigns.length ? <ul className={styles.records}>{activeCampaigns.slice(0, 3).map(campaign => <li className={styles.record} key={campaign.id}><div><h4>{campaign.name}</h4><div className={styles.recordMeta}><span className={styles.badge} data-tone={statusTone(campaign.status)}>{CAMPAIGN_STATUS_LABELS[campaign.status]}</span><small>{audienceLabel(campaign.audience)}</small></div></div><button className={`${styles.button} ${styles.smallButton}`} onClick={() => { setSelectedCampaignId(campaign.id); selectView("campanas"); }}>Revisar</button></li>)}</ul>
            : <><p>Una nueva variedad, una horneada especial o un recordatorio para pedir. Crea el mensaje en español e inglés y revisa todo antes de confirmar.</p><div className={styles.actions}><button className={styles.primary} onClick={createCampaign}>Preparar una campaña</button><button className={styles.textButton} onClick={() => selectView("suscriptores")}>Ver suscriptores</button></div></>}
          <p className={styles.hint}>Los borradores se guardan sin enviar. La programación y el envío siempre requieren tu confirmación.</p>
        </section>
        <section className={styles.card}><h3>Estado del servicio</h3>{health ? <><ul className={styles.healthList}>
          <li><Icon name={health.providerConfigured ? "check" : "alert"} size={16} /><div><strong>{health.providerConfigured ? "Envío configurado" : "Envío pendiente de configuración"}</strong><small>El resultado real de cada correo se registra en su historial.</small></div></li>
          <li><Icon name={health.cronConfigured ? "clock" : "alert"} size={16} /><div><strong>{health.cronConfigured ? health.lastRunAt ? "Procesamiento automático" : "Pendiente de la primera ejecución" : "Procesamiento automático pendiente"}</strong><small>{health.cronConfigured ? `Revisión de pendientes aproximadamente cada ${health.scheduleIntervalMinutes} minutos.` : "Revisa la configuración antes de programar campañas."}{health.lastRunAt ? ` Última ejecución: ${emailDate(health.lastRunAt)}.` : " Todavía no consta una ejecución."}</small></div></li>
          <li><Icon name={health.webhookConfigured || health.providerReadAccess === true ? "check" : "alert"} size={16} /><div><strong>{health.webhookConfigured || health.providerReadAccess === true ? "Seguimiento de estados preparado" : "Seguimiento de entregas por verificar"}</strong><small>{health.providerReadAccess === false ? "El servicio no ha permitido consultar entregas. Revisa la conexión para actualizar los resultados." : "Las entregas, aperturas y clics aparecen cuando el proveedor los confirma."}</small></div></li>
        </ul>{health.lastError && <p className={styles.warning}>{health.lastError}</p>}</> : <p className={styles.hint}>{loading ? "Consultando configuración…" : "No disponible. Actualiza para consultar el servicio."}</p>}</section>
      </div>
      <section className={styles.card}><div className={styles.sectionHead}><div><h3>La lista de novedades y los pedidos, bien organizados</h3><p>Los suscriptores eligen recibir campañas. Los correos de pedidos acompañan cada compra y conservan sus propios ajustes e historial.</p></div><button className={styles.button} onClick={() => selectView("automaticos")}>Ver correos automáticos</button></div></section>
    </div>
    <div hidden={view !== "campanas"} className={styles.view}><Campaigns request={request} response={response} visible={view === "campanas"} newDraftNonce={newDraftNonce} selectedCampaignId={selectedCampaignId} onChanged={refresh} onCloseCampaign={() => setSelectedCampaignId(null)} /></div>
    {visited.has("suscriptores") && <div hidden={view !== "suscriptores"} className={styles.view}><Subscribers request={request} visible={view === "suscriptores"} onChanged={refresh} /></div>}
    {visited.has("automaticos") && <div hidden={view !== "automaticos"} className={`${styles.view} ${styles.stack}`}><header className={styles.sectionHead}><div><h3>Correos automáticos e historial</h3><p>Consulta cada plantilla, revisa los envíos y decide qué avisos recibe el equipo.</p></div></header><CorreosTab actions={correosActions} /></div>}
  </section>;
}

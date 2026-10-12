"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import PushToggle from "@/components/portal/PushToggle";
import type { Order } from "@/lib/types";
import type { WhatsappMessage, WhatsappThread } from "@/lib/whatsappInbox";
import { replyWindowOpen } from "@/lib/communicationPolicy";
import styles from "./whatsappInbox.module.css";

type Config = { ready: boolean; phone: string; credentials: boolean; sender: boolean; enabled: boolean; incomingUrl: string; statusUrl: string };
const statusLabel: Record<string, string> = { sending: "Enviando", accepted: "Aceptado", queued: "En cola", sent: "Enviado", delivered: "Entregado", read: "Leído", received: "Recibido", unknown: "Envío por revisar", failed: "No enviado", undelivered: "No entregado" };
const clock = (date: number) => new Date(date).toLocaleString("es", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export default function WhatsAppInbox({ orders }: { orders: Order[] }) {
  const { user, getToken } = useAuth();
  const [config, setConfig] = useState<Config | null>(null), [threads, setThreads] = useState<WhatsappThread[]>([]), [selected, setSelected] = useState("");
  const [thread, setThread] = useState<WhatsappThread | null>(null), [messages, setMessages] = useState<WhatsappMessage[]>([]);
  const [filter, setFilter] = useState("open"), [search, setSearch] = useState(""), [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [loaded, setLoaded] = useState(false), [moreThreads, setMoreThreads] = useState(false), [moreMessages, setMoreMessages] = useState(false);
  const [orderId, setOrderId] = useState("");
  const selectedRef = useRef(selected); selectedRef.current = selected;
  const requestRef = useRef<{ thread: string; body: string; id: string } | null>(null);
  const refreshRef = useRef(false), alive = useRef(true), endRef = useRef<HTMLDivElement>(null);
  const api = useCallback(async (suffix = "", body?: unknown) => {
    const token = await getToken();
    if (!token) throw new Error("Vuelve a iniciar sesión.");
    const response = await fetch(`/api/admin/whatsapp${suffix}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "No se pudo cargar WhatsApp.");
    return data;
  }, [getToken]);
  const refresh = useCallback(async () => {
    if (refreshRef.current) return;
    refreshRef.current = true;
    const current = selectedRef.current;
    try {
      const [list, detail] = await Promise.all([api(), current ? api(`?thread=${current}`) : Promise.resolve(null)]);
      if (!alive.current) return;
      setConfig(list.config); setThreads(previous => [...list.threads, ...previous.filter(t => !list.threads.some((n: WhatsappThread) => n.id === t.id))].sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id))); setMoreThreads(list.hasMore); setLoaded(true);
      if (detail && selectedRef.current === current) { setThread(detail.thread); setMessages(previous => { const merged = new Map(previous.map(m => [m.id, m])); for (const m of detail.messages) merged.set(m.id, m); return [...merged.values()].sort((a, b) => a.createdAt - b.createdAt); }); }
    } catch (e) { if (alive.current) { setError((e as Error).message); setLoaded(true); } }
    finally { refreshRef.current = false; }
  }, [api]);
  useEffect(() => {
    alive.current = true;
    const id = new URL(window.location.href).searchParams.get("thread");
    if (id && /^[a-f0-9]{64}$/.test(id)) { selectedRef.current = id; setSelected(id); }
    void refresh();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 10000);
    const visible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", visible);
    return () => { alive.current = false; clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [refresh]);
  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    void api(`?thread=${selected}`).then(data => { if (!cancelled) { setThread(data.thread); setMessages(data.messages); setMoreMessages(data.hasMore); setOrderId(data.thread.orderId || ""); } }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [selected, api]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest" }); }, [selected, messages.at(-1)?.id]);
  async function action(value: string, extra: Record<string, unknown> = {}) {
    if (!thread || busy) return;
    setBusy(true); setError("");
    try { await api("", { threadId: thread.id, action: value, lastInboundSid: thread.lastInboundSid, ...extra }); await refresh(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function send() {
    if (!thread || busy) return;
    const body = (drafts[thread.id] || "").trim();
    if (!body) return;
    const id = thread.id;
    if (requestRef.current?.thread !== id || requestRef.current.body !== body) requestRef.current = { thread: id, body, id: crypto.randomUUID() };
    setBusy(true); setError("");
    try {
      const result = await api("", { action: "reply", threadId: id, body, requestId: requestRef.current.id, lastInboundSid: thread.lastInboundSid });
      if (["unknown", "sending", "failed", "undelivered"].includes(result.status)) {
        if (["failed", "undelivered"].includes(result.status)) requestRef.current = null;
        throw new Error("El mensaje aún no tiene un envío confirmado. Revisa su estado antes de reenviar.");
      }
      requestRef.current = null; setDrafts(previous => ({ ...previous, [id]: "" })); await refresh();
    } catch (e) { setError((e as Error).message); await refresh(); }
    finally { setBusy(false); }
  }
  async function older(kind: "threads" | "messages") {
    setBusy(true); setError("");
    try {
      const oldestId = kind === "threads" ? threads.at(-1)?.id : messages[0]?.id;
      const before = kind === "threads" ? threads.at(-1)?.updatedAt : messages[0]?.createdAt;
      const data = await api(`?${kind === "messages" ? `thread=${selected}&` : ""}before=${before}&cursor=${oldestId}`);
      if (kind === "threads") { setThreads(prev => [...prev, ...data.threads.filter((t: WhatsappThread) => !prev.some(p => p.id === t.id))]); setMoreThreads(data.hasMore); }
      else { setMessages(prev => [...data.messages.filter((m: WhatsappMessage) => !prev.some(p => p.id === m.id)), ...prev]); setMoreMessages(data.hasMore); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const mine = thread?.assignedUid === user?.uid, openWindow = thread ? replyWindowOpen(thread.lastInboundAt) : false;
  const filtered = threads.filter(t => (filter === "all" || t.status === filter) && `${t.name} ${t.phone} ${t.preview}`.toLowerCase().includes(search.toLowerCase()));
  const draft = drafts[selected] || "";
  return <div className={styles.root}>
    <PushToggle />
    {config && !config.ready && <div className={styles.setup}>
      <img src="/mascot.svg" alt="" width="52" height="52" />
      <div><strong>La bandeja está preparada. Falta conectar el número.</strong><p>Registra el número de NOT en WhatsApp desde Twilio y vincula la cuenta de Meta. Cuando se complete, aquí llegarán las conversaciones de los tres dispositivos.</p>
      <ol><li>{config.credentials ? "Conexión con Twilio configurada." : "Conectar la cuenta de Twilio."}</li><li>{config.sender ? `Número seleccionado: ${config.phone}.` : "Registrar el número como remitente de WhatsApp."}</li><li>{config.enabled ? "WhatsApp habilitado." : "Completar la activación y comprobar un mensaje real."}</li></ol>
      <a href="https://www.twilio.com/docs/whatsapp/self-sign-up" target="_blank" rel="noreferrer">Abrir guía de activación</a>
      <details><summary>Datos para conectar la bandeja</summary><p>En el remitente de WhatsApp de Twilio, configura estas direcciones con método POST:</p><label>Mensajes entrantes<input readOnly value={config.incomingUrl} onFocus={e => e.currentTarget.select()} /></label><label>Estado de los mensajes<input readOnly value={config.statusUrl} onFocus={e => e.currentTarget.select()} /></label></details></div>
    </div>}
    {error && <div className={styles.error} role="alert">{error}<button onClick={() => { setError(""); void refresh(); }}>Actualizar</button></div>}
    <div className={`${styles.workspace} ${selected ? styles.selected : ""}`}>
      <aside className={styles.list} aria-label="Conversaciones de WhatsApp">
        <div className={styles.listHead}><strong>WhatsApp de NOT</strong><span>{config?.phone || "Número pendiente"}</span><input aria-label="Buscar conversaciones" placeholder="Buscar cliente o mensaje" value={search} onChange={e => setSearch(e.target.value)} /><div className={styles.filters}>{[["open", "Pendientes"], ["resolved", "Resueltas"], ["all", "Todas"]].map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div></div>
        {!loaded ? <p className={styles.empty}>Cargando conversaciones…</p> : filtered.length === 0 ? <div className={styles.empty}><img src="/mascot.svg" alt="" width="72" height="72" /><p>{config?.ready ? "No hay conversaciones en esta vista." : "El primer mensaje aparecerá aquí cuando conectemos WhatsApp."}</p></div> : filtered.map(t => <button className={`${styles.row} ${selected === t.id ? styles.current : ""}`} key={t.id} onClick={() => { setThread(null); setSelected(t.id); selectedRef.current = t.id; setError(""); }}><strong>{t.name}{t.unread > 0 && <span className={styles.badge}>{t.unread}</span>}</strong><span>{t.preview}</span><small>{clock(t.updatedAt)} · {t.assignedName ? `Atiende ${t.assignedName}` : "Sin asignar"}</small></button>)}
        {moreThreads && <button className="btn" disabled={busy} onClick={() => void older("threads")}>Cargar más conversaciones</button>}
      </aside>
      <section className={styles.chat} aria-label="Conversación seleccionada">
        {!selected ? <div className={styles.empty}><img src="/mascot.svg" alt="" width="100" height="100" /><h3>Un número. Todo el equipo.</h3><p>Elige una conversación y pulsa «Atender». Los demás verán quién está respondiendo.</p></div> : !thread ? <p className={styles.empty}>Cargando conversación…</p> : <>
          <header className={styles.chatHead}><button className={styles.back} onClick={() => { setSelected(""); setThread(null); }}>← Conversaciones</button><strong>{thread.name}</strong><span>{thread.phone} · {thread.assignedName ? `Atiende ${thread.assignedName}` : "Sin asignar"}</span><div className={styles.actions}>
            {thread.status === "resolved" ? <button disabled={busy} onClick={() => void action("reopen")}>Reabrir</button> : mine ? <><button disabled={busy || !!thread.sendingId} onClick={() => void action("resolve")}>Marcar resuelta</button><button disabled={busy || !!thread.sendingId} onClick={() => void action("release")}>Liberar</button></> : <button disabled={busy || !!thread.sendingId} onClick={() => void action(thread.assignedUid ? "takeover" : "claim")}>{thread.assignedUid ? "Tomar conversación" : "Atender"}</button>}
          </div></header>
          <div className={styles.order}><label>Pedido relacionado<select aria-label="Vincular pedido" value={orderId} onChange={e => setOrderId(e.target.value)}><option value="">Selecciona un pedido</option>{orders.slice(0, 100).map(o => <option key={o.id} value={o.id}>{o.orderNum} · {o.customerName}</option>)}</select></label><button disabled={busy || !orderId} onClick={() => void action("link", { orderId })}>Vincular</button>{thread.orderId && <a href={`/app/admin?s=pedidos&q=${encodeURIComponent(thread.orderNum || thread.orderId)}`}>Ver {thread.orderNum}</a>}</div>
          <div className={styles.messages} aria-live="polite" aria-relevant="additions">
            {moreMessages && <button disabled={busy} onClick={() => void older("messages")}>Cargar mensajes anteriores</button>}
            {messages.map(m => <div key={m.id} className={`${styles.message} ${m.direction === "out" ? styles.out : styles.in}`}><p>{m.body || "Adjunto recibido"}</p>{!!m.mediaCount && <small>{m.mediaCount} adjunto(s). Consulta los archivos en Twilio.</small>}<small>{clock(m.createdAt)}{m.direction === "out" ? ` · ${m.senderName || "NOT"} · ${statusLabel[m.status] || m.status}` : ""}</small></div>)}<div ref={endRef} />
          </div>
          <form className={styles.composer} onSubmit={e => { e.preventDefault(); void send(); }}>
            {!openWindow && <p>La ventana de respuesta de 24 horas terminó. Espera un mensaje nuevo del cliente; los avisos fuera de esa ventana requieren una plantilla aprobada.</p>}
            {!!thread.sendingId && <p role="status">Hay un envío en curso o pendiente de revisar. Evitamos reenviarlo para no duplicar el mensaje.</p>}
            <textarea aria-label="Respuesta por WhatsApp" placeholder={mine ? "Escribe tu respuesta…" : "Pulsa Atender para responder"} maxLength={1600} value={draft} onChange={e => setDrafts(previous => ({ ...previous, [selected]: e.target.value }))} disabled={!mine || !config?.ready || !openWindow || !!thread.sendingId || thread.status !== "open"} />
            <div><small>{draft.length}/1600</small><button className="btn" type="submit" disabled={busy || !draft.trim() || !mine || !config?.ready || !openWindow || !!thread.sendingId || thread.status !== "open"}>{busy ? "Procesando…" : "Enviar respuesta"}</button></div>
          </form>
        </>}
      </section>
    </div>
  </div>;
}

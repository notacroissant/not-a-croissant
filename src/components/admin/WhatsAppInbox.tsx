"use client";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useAuth } from "@/context/AuthContext";
import PushToggle from "@/components/portal/PushToggle";
import type { Order } from "@/lib/types";
import type { WhatsappMessage, WhatsappThread } from "@/lib/whatsappInbox";
import { replyWindowOpen } from "@/lib/communicationPolicy";
import { agentDisplayName, normalizeWhatsappPhone, matchingWhatsappOrders, whatsappOrderSummary } from "@/lib/whatsappWorkspace";
import styles from "./whatsappInbox.module.css";

type Config = { orderAutomationEnabled?: boolean; ready: boolean; phone: string; credentials: boolean; sender: boolean; enabled: boolean; incomingUrl: string; statusUrl: string };
const statusLabel: Record<string, string> = { sending: "Enviando", accepted: "Aceptado", queued: "En cola", sent: "Enviado", delivered: "Entregado", read: "Leído", received: "Recibido", unknown: "Envío por revisar", failed: "No enviado", undelivered: "No entregado" };
const clock = (date: number) => new Date(date).toLocaleString("es", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export default function WhatsAppInbox({ orders, onOpenOrder }: { orders: Order[]; onOpenOrder: (id: string) => void }) {
  const { user, profile, getToken } = useAuth();
  const [config, setConfig] = useState<Config | null>(null), [threads, setThreads] = useState<WhatsappThread[]>([]), [selected, setSelected] = useState("");
  const [thread, setThread] = useState<WhatsappThread | null>(null), [messages, setMessages] = useState<WhatsappMessage[]>([]);
  const [filter, setFilter] = useState("open"), [search, setSearch] = useState(""), [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [loaded, setLoaded] = useState(false), [moreThreads, setMoreThreads] = useState(false), [moreMessages, setMoreMessages] = useState(false);
  const [orderId, setOrderId] = useState(""), [orderSearch, setOrderSearch] = useState("");
  const [locale, setLocale] = useState<"es" | "en">("en");
  const [entryMessage, setEntryMessage] = useState("");
  const agent = agentDisplayName(profile?.name || user?.displayName);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.("(max-width: 700px)");
    if (!query) return;
    const update = () => setMobile(query.matches);
    update(); query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const [viewport, setViewport] = useState<{ height: number; top: number } | null>(null);
  const messageList = useRef<HTMLDivElement>(null), followLatest = useRef(true);
  useEffect(() => {
    if (!selected) return;
    const visual = window.visualViewport;
    const update = () => setViewport({ height: visual?.height || window.innerHeight, top: visual?.offsetTop || 0 });
    update(); visual?.addEventListener("resize", update); visual?.addEventListener("scroll", update); window.addEventListener("resize", update);
    return () => { visual?.removeEventListener("resize", update); visual?.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, [selected]);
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
    const phone = new URL(window.location.href).searchParams.get("phone");
    if (!id && phone) void api(`?phone=${encodeURIComponent(phone)}`).then(data => {
      if (!alive.current) return;
      if (data.threadId) { selectedRef.current = data.threadId; setSelected(data.threadId); }
      else setEntryMessage("Este teléfono todavía no tiene una conversación en NOT. Pide al cliente que escriba al WhatsApp de NOT para empezar a atenderlo aquí.");
    }).catch(e => { if (alive.current) setError(e.message); });
    else if (!id && new URL(window.location.href).searchParams.has("order")) setEntryMessage("El pedido no tiene un teléfono válido. Corrígelo en el pedido para encontrar su conversación.");
    void refresh();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 10000);
    const visible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", visible);
    return () => { alive.current = false; clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [refresh, api]);
  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    void api(`?thread=${selected}`).then(data => { if (!cancelled) { setThread(data.thread); setMessages(data.messages); setMoreMessages(data.hasMore); setOrderId(data.thread.orderId || (normalizeWhatsappPhone(new URL(window.location.href).searchParams.get("phone")) === data.thread.phone ? new URL(window.location.href).searchParams.get("order") || "" : "")); } }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [selected, api]);
  useEffect(() => { if (followLatest.current) endRef.current?.scrollIntoView({ block: "nearest" }); }, [selected, messages.at(-1)?.id, viewport?.height]);
  async function action(value: string, extra: Record<string, unknown> = {}) {
    if (!thread || busy) return;
    setBusy(true); setError("");
    try { await api("", { threadId: thread.id, action: value, lastInboundSid: thread.lastInboundSid, ...extra }); await refresh(); window.dispatchEvent(new Event("not-whatsapp-updated")); }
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
      requestRef.current = null; followLatest.current = true; setDrafts(previous => ({ ...previous, [id]: "" })); await refresh(); window.dispatchEvent(new Event("not-whatsapp-updated"));
    } catch (e) { setError((e as Error).message); await refresh(); }
    finally { setBusy(false); }
  }
  async function older(kind: "threads" | "messages") {
    setBusy(true); setError("");
    const current = selectedRef.current, oldHeight = messageList.current?.scrollHeight || 0, oldTop = messageList.current?.scrollTop || 0;
    try {
      const oldestId = kind === "threads" ? threads.at(-1)?.id : messages[0]?.id;
      const before = kind === "threads" ? threads.at(-1)?.updatedAt : messages[0]?.createdAt;
      const data = await api(`?${kind === "messages" ? `thread=${selected}&` : ""}before=${before}&cursor=${oldestId}`);
      if (kind === "threads") { setThreads(prev => [...prev, ...data.threads.filter((t: WhatsappThread) => !prev.some(p => p.id === t.id))]); setMoreThreads(data.hasMore); }
      else if (selectedRef.current === current) { followLatest.current = false; setMessages(prev => [...data.messages.filter((m: WhatsappMessage) => !prev.some(p => p.id === m.id)), ...prev]); setMoreMessages(data.hasMore); requestAnimationFrame(() => { if (selectedRef.current === current && messageList.current) messageList.current.scrollTop = oldTop + messageList.current.scrollHeight - oldHeight; }); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const mine = thread?.assignedUid === user?.uid, openWindow = thread ? replyWindowOpen(thread.lastInboundAt) : false;
  const filtered = threads.filter(t => (filter === "all" || (filter === "mine" ? t.status === "open" && t.assignedUid === user?.uid : filter === "unassigned" ? t.status === "open" && !t.assignedUid : filter === "unread" ? t.unread > 0 : t.status === filter)) && `${t.name} ${t.phone} ${t.preview} ${t.orderNum || ""} ${t.assignedName || ""}`.toLowerCase().includes(search.toLowerCase()));
  const draft = drafts[selected] || "";
  const matches = thread ? matchingWhatsappOrders(orders, thread.phone) : [];
  const linkedOrder = orders.find(o => o.id === thread?.orderId);
  const choices = orderSearch.trim() ? orders.filter(o => `${o.orderNum} ${o.customerName} ${o.customerPhone || ""}`.toLowerCase().includes(orderSearch.toLowerCase())).slice(0, 30) : matches;
  const responseMinutes = thread ? Math.max(0, Math.ceil((thread.lastInboundAt + 86400000 - Date.now()) / 60000)) : 0;
  function insertReply(kind: "hello" | "order" | "shop" | "thanks") {
    if (!thread) return;
    const en = locale === "en";
    const body = kind === "order" && linkedOrder ? whatsappOrderSummary(linkedOrder, locale)
      : kind === "shop" ? (en ? "Your next box of medialunas is one click away. Order here: https://www.notacroissant.com/app" : "Tu próxima caja de medialunas está a un clic. Haz tu pedido aquí: https://www.notacroissant.com/app")
      : kind === "thanks" ? (en ? "Thanks for choosing NOT! Anything else we can help you with?" : "¡Gracias por elegir NOT! ¿Te ayudamos con algo más?")
      : en ? `Hi ${thread.name}! Welcome to Not a Croissant. How can we help with your medialunas?` : `¡Hola, ${thread.name}! Bienvenido a Not a Croissant. ¿En qué te ayudamos con tus medialunas?`;
    setDrafts(previous => ({ ...previous, [selected]: previous[selected] ? `${previous[selected]}\n\n${body}` : body }));
  }
  const workspace = (
    <div className={`${styles.workspace} ${selected ? styles.selected : ""}`} style={viewport ? { "--wa-viewport-height": `${viewport.height}px`, "--wa-viewport-top": `${viewport.top}px` } as CSSProperties : undefined}>
      <aside className={styles.list} aria-label="Conversaciones de WhatsApp">
        <div className={styles.listHead}><strong>WhatsApp de NOT</strong><span>{config?.phone || "Número pendiente"}</span><input aria-label="Buscar conversaciones" placeholder="Cliente, teléfono, pedido o mensaje" value={search} onChange={e => setSearch(e.target.value)} /><div className={styles.filters}>{[["open", "Pendientes"], ["unread", "Sin responder"], ["mine", "Mías"], ["unassigned", "Sin asignar"], ["resolved", "Resueltas"], ["all", "Todas"]].map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div></div>
        {!loaded ? <p className={styles.empty}>Cargando conversaciones…</p> : filtered.length === 0 ? <div className={styles.empty}><img src="/mascot.svg" alt="" width="72" height="72" /><p>{config?.ready ? "No hay conversaciones en esta vista." : "El primer mensaje aparecerá aquí cuando conectemos WhatsApp."}</p></div> : filtered.map(t => <button className={`${styles.row} ${selected === t.id ? styles.current : ""}`} key={t.id} disabled={busy} onClick={() => { if (selectedRef.current === t.id) return; followLatest.current = true; setThread(null); setMessages([]); setSelected(t.id); selectedRef.current = t.id; setError(""); setEntryMessage(""); setOrderSearch(""); }}><strong>{t.name}{t.unread > 0 && <span className={styles.badge}>{t.unread}</span>}</strong><span>{t.preview}</span>{t.orderNum && <span className={styles.orderTag}>{t.orderNum}</span>}<small>{clock(t.updatedAt)} · {t.assignedName ? `Atiende ${t.assignedName}` : "Sin asignar"}</small></button>)}
        {moreThreads && <button className="btn" disabled={busy} onClick={() => void older("threads")}>Cargar más conversaciones</button>}
      </aside>
      <section className={styles.chat} aria-label="Conversación seleccionada">
    {selected && error && <div className={styles.error} role="alert">{error}<button onClick={() => { setError(""); void refresh(); }}>Actualizar</button></div>}
        {!selected ? <div className={styles.empty}><img src="/mascot.svg" alt="" width="100" height="100" /><h3>Un número. Todo el equipo.</h3><p>Elige una conversación y pulsa «Atender». Los demás verán quién está respondiendo.</p></div> : !thread ? <p className={styles.empty}>Cargando conversación…</p> : <>
          <header className={styles.chatHead}><button className={styles.back} disabled={busy} onClick={() => { selectedRef.current = ""; setSelected(""); setThread(null); setMessages([]); }}>← Conversaciones</button><strong>{thread.name}</strong><span>{thread.phone}</span><div className={styles.agent}><span className={styles.avatar}>{agentDisplayName(thread.assignedName).slice(0, 1)}</span><div><strong>{thread.assignedName ? `${thread.assignedName}${mine ? " (tú)" : ""}` : "Sin asignar"}</strong><span>{thread.assignedName ? "Responsable de esta conversación" : "Pulsa Atender para hacerte cargo"}</span></div><span className={styles.window}>{openWindow ? `Respuesta libre · ${Math.floor(responseMinutes / 60)} h ${responseMinutes % 60} min` : "Ventana cerrada"}</span></div><div className={styles.actions} aria-label="Acciones de atención"><div>
            {thread.status === "resolved" ? <button disabled={busy} onClick={() => void action("reopen")}><span aria-hidden="true">↻</span> Reabrir</button> : mine ? <><button disabled={busy || !!thread.sendingId} onClick={() => void action("resolve")} aria-label="Marcar resuelta"><span aria-hidden="true">✓</span> Resolver</button><button disabled={busy || !!thread.sendingId} onClick={() => void action("release")} title="Dejar disponible para otro miembro del equipo"><span aria-hidden="true">↗</span> Liberar</button></> : <button disabled={busy || !!thread.sendingId} onClick={() => void action(thread.assignedUid ? "takeover" : "claim")}><span aria-hidden="true">＋</span> {thread.assignedUid ? "Tomar conversación" : "Atender"}</button>}
          </div></div></header>
          <details className={styles.context} key={thread.id}>
            <summary>{thread.orderNum ? `Pedido ${thread.orderNum}` : matches.length ? `${matches.length} pedido(s) con este teléfono` : "Vincular un pedido"}</summary>
            {linkedOrder && <div className={styles.orderCard}><div><strong>{linkedOrder.orderNum} · {linkedOrder.customerName}</strong><span>${(linkedOrder.totalCents / 100).toFixed(2)} · {linkedOrder.balanceDueCents && linkedOrder.balanceDueCents > 0 ? `Saldo pendiente: $${(linkedOrder.balanceDueCents / 100).toFixed(2)}` : linkedOrder.paymentStatus === "paid" ? "Pagado" : linkedOrder.paymentStatus === "refunded" ? "Reembolsado" : "Pago pendiente"} · {linkedOrder.fulfillment === "delivery" ? "Delivery" : "Recogida"}</span><span>{linkedOrder.cancelledAt ? "Cancelado" : ["Recibido", "En preparación", "Listo", "En reparto", "Entregado"][linkedOrder.status]}</span><span>{linkedOrder.confirmedDate ? `Fecha confirmada: ${linkedOrder.confirmedDate}` : "Fecha pendiente de confirmar"}</span><span>{linkedOrder.items.map(i => `${i.qty} × ${i.name}`).join(" · ")}</span></div><button type="button" onClick={() => onOpenOrder(linkedOrder.id)}>Gestionar pedido</button></div>}
            {thread.orderId && !linkedOrder && <button type="button" onClick={() => onOpenOrder(thread.orderId!)}>Abrir {thread.orderNum}</button>}
            <div className={styles.order}>
              <label>Buscar pedido<input aria-label="Buscar pedido para vincular" placeholder="Número, nombre o teléfono" value={orderSearch} onChange={e => setOrderSearch(e.target.value)} /></label>
              <label>{orderSearch ? "Resultados" : "Coincidencias por teléfono"}<select aria-label="Vincular pedido" value={orderId} onChange={e => setOrderId(e.target.value)}><option value="">Selecciona un pedido</option>{orderId && !choices.some(o => o.id === orderId) && <option value={orderId}>{orders.find(o => o.id === orderId)?.orderNum || thread.orderNum || "Pedido seleccionado"}</option>}{choices.map(o => <option key={o.id} value={o.id}>{o.orderNum} · {o.customerName}</option>)}</select></label>
              <button disabled={busy || !orderId || orderId === thread.orderId} onClick={() => void action("link", { orderId })}>Vincular</button>
              {thread.orderId && <button disabled={busy} onClick={() => void action("unlink")}>Desvincular</button>}
            </div><p className={styles.hint}>Las coincidencias son sugerencias. Comprueba el cliente antes de vincular. Se muestran los pedidos cargados en el panel.</p>
          </details>
          <div ref={messageList} onScroll={e => { const el = e.currentTarget; followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className={styles.messages} aria-live="polite" aria-relevant="additions">
            {moreMessages && <button disabled={busy} onClick={() => void older("messages")}>Cargar mensajes anteriores</button>}
            {messages.map(m => <div key={m.id} className={`${styles.message} ${m.direction === "out" ? styles.out : styles.in}`}><strong className={styles.messageAuthor}>{m.direction === "out" ? (m.automatic ? "NOT · Automático" : `${agentDisplayName(m.senderName)} · NOT`) : thread.name}</strong><p>{m.body || "Adjunto recibido"}</p>{m.automatic && <small>Pedido {m.orderNum} · NOT · Automático</small>}{m.errorCode && <small>Error de Twilio: {m.errorCode}</small>}{m.statusHistory?.length ? <details><summary>Historial de entrega</summary>{m.statusHistory.map((h, i) => <p key={i}>{clock(h.at)} · {statusLabel[h.status] || h.status}{h.errorCode ? ` · Error ${h.errorCode}` : ""}</p>)}</details> : null}{!!m.mediaCount && <small>{m.mediaCount} adjunto(s). Consulta los archivos en Twilio.</small>}<small>{clock(m.createdAt)}{m.direction === "out" ? ` · ${m.senderName || "NOT"} · ${statusLabel[m.status] || m.status}` : ""}</small></div>)}<div ref={endRef} />
          </div>
          <form className={styles.composer} onSubmit={e => { e.preventDefault(); void send(); }}>
            {!openWindow && <p>La ventana de respuesta de 24 horas terminó. Espera un mensaje nuevo del cliente; los avisos fuera de esa ventana requieren una plantilla aprobada.</p>}
            {!!thread.sendingId && <p role="status">Hay un envío en curso o pendiente de revisar. Evitamos reenviarlo para no duplicar el mensaje.</p>}
            <details className={styles.quickReplies}><summary>Respuestas rápidas</summary><div><label>Idioma<select aria-label="Idioma de respuestas rápidas" value={locale} onChange={e => setLocale(e.target.value as "es" | "en")}><option value="en">English</option><option value="es">Español</option></select></label>{[["hello", "Saludo"], ["order", "Resumen del pedido"], ["shop", "Enlace para pedir"], ["thanks", "Despedida"]].map(([key, label]) => <button type="button" key={key} disabled={busy || !mine || (key === "order" && !linkedOrder)} onClick={() => insertReply(key as "hello" | "order" | "shop" | "thanks")}>{label}</button>)}</div></details>
            <div className={styles.composeRow}>
            <textarea aria-label="Respuesta por WhatsApp" placeholder={mine ? "Escribe tu respuesta…" : "Pulsa Atender para responder"} maxLength={1600} value={draft} onChange={e => setDrafts(previous => ({ ...previous, [selected]: e.target.value }))} disabled={busy || !mine || !config?.ready || !openWindow || !!thread.sendingId || thread.status !== "open"} /><button className={styles.send} aria-label="Enviar respuesta" title="Enviar respuesta" type="submit" disabled={busy || !draft.trim() || draft.length > 1600 || !mine || !config?.ready || !openWindow || !!thread.sendingId || thread.status !== "open"}><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 12 7-7 7 7M12 5v15" /></svg><span>{busy ? "…" : "Enviar"}</span></button>
            </div>
            <small className={styles.composeHint}>{draft.length}/1600 · {mine ? `Respondes como ${agent}` : "Pulsa Atender para responder"}</small>

          </form>
        </>}
      </section>
    </div>
  );
  return <div className={styles.root}>
    <div className={styles.overview}><div><span>ATENCIÓN AL CLIENTE</span><h2>Una conversación. Todo el contexto.</h2><p>Pedidos, equipo y respuestas en el mismo lugar.</p></div><PushToggle /></div>
    {config && <p className={styles.notice}>{config.orderAutomationEnabled ? "Avisos de pedidos habilitados; cada envío requiere consentimiento y aprobación vigente de todas las plantillas." : "Avisos automáticos de pedidos desactivados. La atención manual sigue disponible."}</p>}
    {entryMessage && <div className={styles.notice} role="status">{entryMessage}{config?.phone && <p>Número de NOT: <strong>{config.phone}</strong></p>}</div>}
    {config && !config.ready && <div className={styles.setup}>
      <img src="/mascot.svg" alt="" width="52" height="52" />
      <div><strong>La bandeja está preparada. Falta conectar el número.</strong><p>Registra el número de NOT en WhatsApp desde Twilio y vincula la cuenta de Meta. Cuando se complete, aquí llegarán las conversaciones de los tres dispositivos.</p>
      <ol><li>{config.credentials ? "Conexión con Twilio configurada." : "Conectar la cuenta de Twilio."}</li><li>{config.sender ? `Número seleccionado: ${config.phone}.` : "Registrar el número como remitente de WhatsApp."}</li><li>{config.enabled ? "WhatsApp habilitado." : "Completar la activación y comprobar un mensaje real."}</li></ol>
      <a href="https://www.twilio.com/docs/whatsapp/self-sign-up" target="_blank" rel="noreferrer">Abrir guía de activación</a>
      <details><summary>Datos para conectar la bandeja</summary><p>En el remitente de WhatsApp de Twilio, configura estas direcciones con método POST:</p><label>Mensajes entrantes<input readOnly value={config.incomingUrl} onFocus={e => e.currentTarget.select()} /></label><label>Estado de los mensajes<input readOnly value={config.statusUrl} onFocus={e => e.currentTarget.select()} /></label></details></div>
    </div>}

    {!selected && error && <div className={styles.error} role="alert">{error}<button onClick={() => { setError(""); void refresh(); }}>Actualizar</button></div>}
    {mobile && selected ? createPortal(workspace, document.body) : workspace}
  </div>;
}



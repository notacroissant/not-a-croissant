"use client";
import Image from "next/image";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, Fragment, type CSSProperties } from "react";
import { whatsappApi, whatsappRequest } from "./whatsappRequest";
import { useAuth } from "@/context/AuthContext";
import Icon, { IconLabel } from "@/components/ui/Icon";
import WhatsAppPanel from "./WhatsAppPanel";
import WhatsAppCustomerCard from "./WhatsAppCustomerCard";
import type { OrderWorkspaceTab } from "./orderWorkspaceTypes";
import type { CustomerEditDraft } from "./WhatsAppCustomerEditor";
import WhatsAppQuickReplies from "./WhatsAppQuickReplies";
import useWhatsappCustomer from "./useWhatsappCustomer";
import PushToggle from "@/components/portal/PushToggle";
import type { Order } from "@/lib/types";
import type { WhatsappMessage, WhatsappThread } from "@/lib/whatsappInbox";
import { replyWindowOpen } from "@/lib/communicationPolicy";
import { agentDisplayName, normalizeWhatsappPhone, matchingWhatsappOrders } from "@/lib/whatsappWorkspace";
import { quickReplyDraft, type ReplyLocale } from "@/lib/whatsappQuickReplies";
import { lockDocumentScroll } from "@/lib/browserScrollLock";
import styles from "./whatsappInbox.module.css";

type Config = { orderAutomationEnabled?: boolean; ready: boolean; phone: string; credentials: boolean; sender: boolean; enabled: boolean; incomingUrl: string; statusUrl: string };
const statusLabel: Record<string, string> = { sending: "Enviando", accepted: "Aceptado", queued: "En cola", sent: "Enviado", delivered: "Entregado", read: "Leído", received: "Recibido", unknown: "Envío por revisar", failed: "No enviado", undelivered: "No entregado" };
const time = (date: number) => new Date(date).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
const day = (date: number) => new Date(date).toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" });
const clock = (date: number) => new Date(date).toLocaleString("es", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
export default function WhatsAppInbox({ orders, onOpenOrder, orderWorkspaceOpen = false }: { orders: Order[]; onOpenOrder: (id: string, tab?: OrderWorkspaceTab) => void; orderWorkspaceOpen?: boolean }) {
  const { user, profile, getToken } = useAuth();
  const [config, setConfig] = useState<Config | null>(null), [threads, setThreads] = useState<WhatsappThread[]>([]), [selected, setSelected] = useState("");
  const [thread, setThread] = useState<WhatsappThread | null>(null), [messages, setMessages] = useState<WhatsappMessage[]>([]);
  const [filter, setFilter] = useState("open"), [search, setSearch] = useState(""), [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [loaded, setLoaded] = useState(false), [moreThreads, setMoreThreads] = useState(false), [moreMessages, setMoreMessages] = useState(false);
  const [orderId, setOrderId] = useState(""), [orderSearch, setOrderSearch] = useState("");
  const [customerEdits, setCustomerEdits] = useState<Record<string, CustomerEditDraft>>({});
  const [replyLocales, setReplyLocales] = useState<Record<string, ReplyLocale>>({});
  const [entryMessage, setEntryMessage] = useState("");
  const [entryOrderId, setEntryOrderId] = useState("");
  const [choosingOrder, setChoosingOrder] = useState(false);
  const [panel, setPanel] = useState<"order" | "replies" | "details" | "customer" | null>(null);
  const [editorFocused, setEditorFocused] = useState(false), [awayFromLatest, setAwayFromLatest] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const customer = useWhatsappCustomer(thread?.id === selected ? thread : null, orders);
  useEffect(() => { setPanel(null); setEditorFocused(false); setAwayFromLatest(false); }, [selected]);
  const agent = agentDisplayName(profile?.name || user?.displayName);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.("(max-width: 700px)");
    if (!query) return;
    const update = () => setMobile(query.matches);
    update(); query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => { if (mobile && selected) return lockDocumentScroll(); }, [mobile, selected]);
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
  const requests = useRef(new Map<string, { body: string; id: string }>());
  const listRequest = useRef<AbortController | null>(null);
  const chatRequest = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const [listError, setListError] = useState(""), [chatError, setChatError] = useState("");
  const api = useCallback((suffix = "", body?: unknown, signal?: AbortSignal) =>
    whatsappApi(getToken, "/api/admin/whatsapp" + suffix, body, signal), [getToken]);

  // Separate reads so a slow list cannot block a conversation (or vice versa).
  const loadList = useCallback(async (force = false) => {
    if (listRequest.current && !force) return;
    listRequest.current?.abort();
    const request = new AbortController();
    listRequest.current = request;
    try {
      const list = await api("", undefined, request.signal);
      if (request.signal.aborted) return;
      setConfig(list.config);
      setThreads(previous => [...list.threads, ...previous.filter(t => !list.threads.some((n: WhatsappThread) => n.id === t.id))]
        .sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id)));
      setMoreThreads(list.hasMore);
      setListError("");
    } catch (e) {
      if (!request.signal.aborted) setListError((e as Error).message);
    } finally {
      if (listRequest.current === request) { listRequest.current = null; setLoaded(true); }
    }
  }, [api]);
  const initialized = useRef("");
  const loadChat = useCallback(async (id: string, force = false) => {
    if (!id || (chatRequest.current && !force)) return;
    chatRequest.current?.abort();
    const request = new AbortController();
    chatRequest.current = request;
    try {
      const detail = await api(`?thread=${id}`, undefined, request.signal);
      if (request.signal.aborted || selectedRef.current !== id) return;
      setChatError("");
      setThread(detail.thread);
      if (initialized.current !== id) {
        initialized.current = id;
        setMessages(detail.messages);
        setMoreMessages(detail.hasMore);
        const params = new URL(window.location.href).searchParams;
        setOrderId(detail.thread.orderId || (normalizeWhatsappPhone(params.get("phone")) === detail.thread.phone ? params.get("order") || "" : ""));
      } else {
        setMessages(previous => {
          const merged = new Map(previous.map(m => [m.id, m]));
          for (const m of detail.messages) merged.set(m.id, m);
          return [...merged.values()].sort((a, b) => a.createdAt - b.createdAt);
        });
      }
    } catch (e) {
      if (!request.signal.aborted && selectedRef.current === id) setChatError((e as Error).message);
    } finally {
      if (chatRequest.current === request) chatRequest.current = null;
    }
  }, [api]);
  const refresh = useCallback((force = false) => {
    if (!alive.current) return;
    void loadList(force);
    void loadChat(selectedRef.current, force);
  }, [loadList, loadChat]);
  useEffect(() => {
    alive.current = true;
    const entry = new AbortController();
    const id = new URL(window.location.href).searchParams.get("thread");
    if (id && /^[a-f0-9]{64}$/.test(id)) { selectedRef.current = id; setSelected(id); }
    const entryOrder = new URL(window.location.href).searchParams.get("order") || "";
    if (/^[\w-]{1,128}$/.test(entryOrder)) setEntryOrderId(entryOrder);
    const phone = new URL(window.location.href).searchParams.get("phone");
    if (!id && phone) void api(`?phone=${encodeURIComponent(phone)}`, undefined, entry.signal).then(data => {
      if (entry.signal.aborted || selectedRef.current) return;
      if (data.threadId) { selectedRef.current = data.threadId; setSelected(data.threadId); }
      else setEntryMessage("Este teléfono todavía no tiene una conversación en NOT. Abre su pedido y pulsa «Coordinar por WhatsApp» para iniciar el contacto en su idioma, si aceptó este canal.");
    }).catch(e => { if (!entry.signal.aborted && !selectedRef.current) setError(e.message); });
    else if (!id && new URL(window.location.href).searchParams.has("order")) setEntryMessage("El pedido no tiene un teléfono válido. Corrígelo en el pedido para encontrar su conversación.");
    void loadList(true);
    const timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 10000);
    const resume = () => { if (document.visibilityState === "visible") refresh(true); };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      alive.current = false;
      entry.abort();
      listRequest.current?.abort();
      listRequest.current = null;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [refresh, api, loadList]);
  useEffect(() => {
    initialized.current = "";
    setChatError("");
    if (selected) void loadChat(selected, true);
    return () => { chatRequest.current?.abort(); chatRequest.current = null; };
  }, [selected, loadChat]);
  const lastMessageId = messages.at(-1)?.id;
  useLayoutEffect(() => {
    // Scroll only the message log: scrollIntoView also moved the admin page.
    const list = messageList.current;
    if (list && followLatest.current && !panel && !orderWorkspaceOpen) list.scrollTop = list.scrollHeight;
  }, [selected, lastMessageId, viewport?.height, editorFocused, mobile, panel, orderWorkspaceOpen]);
  const refreshCustomer = customer.refresh;
  const wasManagingOrder = useRef(false);
  useEffect(() => {
    if (wasManagingOrder.current && !orderWorkspaceOpen) { void refreshCustomer(); refresh(true); }
    wasManagingOrder.current = orderWorkspaceOpen;
  }, [orderWorkspaceOpen, refreshCustomer, refresh]);
  async function action(value: string, extra: Record<string, unknown> = {}) {
    if (!thread || thread.id !== selectedRef.current || busy) return false;
    setBusy(true); setError("");
    try { await api("", { threadId: thread.id, action: value, lastInboundSid: thread.lastInboundSid, ...extra }); refresh(true); window.dispatchEvent(new Event("not-whatsapp-updated")); return true; }
    catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  async function send() {
    if (!thread || thread.id !== selectedRef.current || busy) return;
    const body = (drafts[thread.id] || "").trim();
    if (!body) return;
    const id = thread.id;
    // An uncertain send keeps its idempotency key even if another chat is used.
    const previous = requests.current.get(id);
    const request = previous?.body === body ? previous : { body, id: crypto.randomUUID() };
    requests.current.set(id, request);
    setBusy(true); setError("");
    try {
      const result = await api("", { action: "reply", threadId: id, body, requestId: request.id, lastInboundSid: thread.lastInboundSid });
      if (["unknown", "sending", "failed", "undelivered"].includes(result.status)) {
        if (["failed", "undelivered"].includes(result.status)) requests.current.delete(id);
        throw new Error("El mensaje aún no tiene un envío confirmado. Revisa su estado antes de reenviar.");
      }
      requests.current.delete(id); followLatest.current = true; setDrafts(previous => ({ ...previous, [id]: "" })); refresh(true); window.dispatchEvent(new Event("not-whatsapp-updated"));
    } catch (e) { setError((e as Error).message); refresh(true); }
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
  useEffect(() => {
    if (!editor.current) return;
    editor.current.style.height = "44px";
    editor.current.style.height = `${Math.max(44, Math.min(editor.current.scrollHeight + 2, mobile ? 88 : 120))}px`;
  }, [draft, selected, mobile]);
  const canCompose = !!thread && mine && !!config?.ready && openWindow && !thread.sendingId && thread.status === "open";
  const composeReason = !config?.ready ? "WhatsApp pendiente de conexión" : thread?.status === "resolved" ? "Reabre la conversación para responder" : !mine ? (thread?.assignedName ? `Está atendiendo ${thread.assignedName}` : "Pulsa Atender para responder") : !openWindow ? (thread?.lastInboundAt ? "La ventana de respuesta ha terminado" : "Espera la respuesta del cliente para escribir libremente") : thread?.sendingId ? "Envío pendiente de confirmar" : "";
  function closeConversation() { setError(""); selectedRef.current = ""; setSelected(""); setThread(null); setMessages([]); setPanel(null); }
  function jumpToLatest() { followLatest.current = true; setAwayFromLatest(false); messageList.current?.scrollTo({ top: messageList.current.scrollHeight, behavior: "auto" }); }
  function openPanel(value: "order" | "replies" | "details" | "customer") { editor.current?.blur(); if (value === "order") { setChoosingOrder(!thread?.orderId); setOrderSearch(""); } setPanel(value); }

  const customerOrders = customer.data?.orders || [];
  const allContextOrders = [...orders, ...customerOrders.filter(o => !orders.some(existing => existing.id === o.id))];
  const matches = thread ? matchingWhatsappOrders(allContextOrders, thread.phone) : [];
  const linkedOrder = allContextOrders.find(o => o.id === thread?.orderId);
  const locale = replyLocales[selected] || customer.data?.profile?.locale || linkedOrder?.locale || "en";
  const choices = orderSearch.trim() ? allContextOrders.filter(o => `${o.orderNum} ${o.customerName} ${o.customerPhone || ""}`.toLowerCase().includes(orderSearch.toLowerCase())).slice(0, 30) : matches;
  const responseMinutes = thread ? Math.max(0, Math.ceil((thread.lastInboundAt + 86400000 - Date.now()) / 60000)) : 0;
  function insertReply(body: string) {
    if (!canCompose || busy) return;
    const next = quickReplyDraft(draft, body);
    if (!next.fits) { setError("La respuesta supera los 1600 caracteres. Acorta el borrador antes de añadirla."); return; }
    setDrafts(previous => ({ ...previous, [selected]: next.text })); setError(""); setPanel(null);
    requestAnimationFrame(() => editor.current?.focus({ preventScroll: true }));
  }
  async function panelAction(value: string, extra: Record<string, unknown> = {}) {
    if (await action(value, extra)) setPanel(null);
  }
  const viewportStyle = viewport ? { "--wa-viewport-height": `${viewport.height}px`, "--wa-viewport-top": `${viewport.top}px` } as CSSProperties : undefined;
  const issue = error || chatError || listError;
  const retry = issue && <div className={styles.error} role="alert">{issue}<button type="button" onClick={() => { setError(""); refresh(true); }}>Actualizar</button></div>;
  const conversations = <aside className={styles.list} aria-label="Conversaciones de WhatsApp">
        <div className={styles.listHead}><strong>WhatsApp de NOT</strong><span>{config?.phone || "Número pendiente"}</span><input aria-label="Buscar conversaciones" placeholder="Cliente, teléfono, pedido o mensaje" value={search} onChange={e => setSearch(e.target.value)} /><div className={styles.filters}>{[["open", "Pendientes"], ["unread", "No leídas"], ["mine", "Mías"], ["unassigned", "Sin asignar"], ["resolved", "Resueltas"], ["all", "Todas"]].map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div></div>
        {!loaded ? <p className={styles.empty}>Cargando conversaciones…</p> : listError && !threads.length ? null : filtered.length === 0 ? <div className={styles.empty}><Image src="/mascot.svg" alt="" width={72} height={72} /><p>{config?.ready ? "No hay conversaciones en esta vista." : "El primer mensaje aparecerá aquí cuando conectemos WhatsApp."}</p></div> : filtered.map(t => <button className={`${styles.row} ${selected === t.id ? styles.current : ""}`} key={t.id} disabled={busy} onClick={() => { if (selectedRef.current === t.id) return; followLatest.current = true; setThread(null); setMessages([]); setSelected(t.id); selectedRef.current = t.id; setError(""); setEntryMessage(""); setOrderSearch(""); }}><strong>{t.name}{t.unread > 0 && <span className={styles.badge}>{t.unread}</span>}</strong><span>{t.preview}</span>{t.orderNum && <span className={styles.orderTag}>{t.orderNum}</span>}<small>{clock(t.updatedAt)} · {t.assignedName ? `Atiende ${t.assignedName}` : "Sin asignar"}</small></button>)}
        {moreThreads && <button className="btn" disabled={busy} onClick={() => void older("threads")}>Cargar más conversaciones</button>}
      </aside>;
  const conversation = <section className={styles.chat} aria-label="Conversación seleccionada">
    {selected && retry}
        {!selected ? <div className={styles.empty}><Image src="/mascot.svg" alt="" width={100} height={100} /><h3>Un número. Todo el equipo.</h3><p>Elige una conversación y pulsa «Atender». Los demás verán quién está respondiendo.</p></div> : !thread ? <><header className={styles.chatHead}><button className={styles.iconButton} aria-label="Volver a conversaciones" onClick={closeConversation}><Icon name="arrowLeft" /></button><strong>{chatError ? "Conversación sin actualizar" : "Cargando conversación…"}</strong></header>{!chatError && <p className={styles.empty}>Preparando el historial</p>}</> : <>
          <header className={styles.chatHead}>
            <button className={`${styles.iconButton} ${styles.back}`} aria-label="Volver a conversaciones" title="Conversaciones" disabled={busy} onClick={closeConversation}><Icon name="arrowLeft" /></button>
            <button type="button" className={`${styles.identity} ${styles.customerNameButton}`} aria-label="Ver ficha del cliente" onClick={() => openPanel("customer")}><strong title={customer.data?.profile?.name || thread.name}>{customer.data?.profile?.name || thread.name}</strong><span>{thread.assignedName ? `${thread.assignedName}${mine ? " (tú)" : ""} · ${thread.status === "resolved" ? "Resuelta" : "Atendiendo"}` : "Sin asignar"}</span></button>
            <div className={styles.actions} aria-label="Acciones de atención">
              {thread.status === "resolved" ? <button className={styles.primaryAction} disabled={busy || !!thread.sendingId} onClick={() => void action("reopen")} aria-label="Reabrir conversación"><IconLabel name="undo">Reabrir</IconLabel></button>
                : mine ? <button className={styles.resolveAction} disabled={busy || !!thread.sendingId} onClick={() => void action("resolve")} aria-label="Marcar resuelta" title="Marcar resuelta"><IconLabel name="check">Resolver</IconLabel></button>
                : <button className={styles.primaryAction} disabled={busy || !!thread.sendingId} onClick={() => thread.assignedUid ? openPanel("details") : void action("claim")} aria-label={thread.assignedUid ? "Reasignar conversación" : "Atender conversación"}><IconLabel name="user">{thread.assignedUid ? "Reasignar" : "Atender"}</IconLabel></button>}
            </div>
            <button className={styles.iconButton} aria-label="Detalles y acciones" title="Detalles y acciones" onClick={() => openPanel("details")}><Icon name="dots" /></button>
          </header>
          <div className={styles.contextBar}>
            <button type="button" className={styles.customerShortcut} aria-label="Ver perfil y pedidos del cliente" onClick={() => openPanel("customer")}><IconLabel name="user">{customer.data?.profile ? `Ficha · ${customer.data.summary.count}` : customer.data?.candidates.length ? "Elegir perfil" : "Ficha"}</IconLabel></button>
            <button type="button" onClick={() => openPanel("order")} aria-label={thread.orderNum ? `Ver pedido ${thread.orderNum}` : "Vincular un pedido"}><IconLabel name="box">{thread.orderNum || (matches.length ? `Pedidos (${matches.length})` : "Vincular pedido")}</IconLabel><Icon name="chevronRight" size={16} /></button>
            <button type="button" className={styles.window} onClick={() => openPanel("details")} title="Tiempo disponible para responder"><Icon name="clock" size={14} /><span>{openWindow ? `${Math.floor(responseMinutes / 60)} h ${responseMinutes % 60} min` : "Ventana cerrada"}</span></button>
          </div>
          <div className={styles.timeline}>
          <div ref={messageList} onScroll={e => { const el = e.currentTarget; followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; setAwayFromLatest(!followLatest.current); }} className={styles.messages} role="log" aria-label="Mensajes de la conversación" aria-live="polite" aria-relevant="additions">
            {moreMessages && <button disabled={busy} onClick={() => void older("messages")}>Cargar mensajes anteriores</button>}
            {messages.map((m, index) => <Fragment key={m.id}>
              {(index === 0 || day(messages[index - 1].createdAt) !== day(m.createdAt)) && <div className={styles.dayDivider}><span>{day(m.createdAt)}</span></div>}
              <div className={`${styles.message} ${m.direction === "out" ? styles.out : styles.in}`}>
                <p>{m.body || "Adjunto recibido"}</p>{!!m.mediaCount && Array.from({ length: Math.min(m.mediaCount || 0, 10) }, (_, i) => <ChatAttachment key={m.id + i} thread={selected} message={m.id} index={i} />)}
                
                {m.automatic && <small>Pedido {m.orderNum}</small>}
                {m.errorCode && <small>Error de Twilio: {m.errorCode}</small>}
                {m.statusHistory?.length ? <details className={styles.deliveryHistory}><summary>Historial de entrega</summary>{m.statusHistory.map((h, i) => <p key={i}>{clock(h.at)} · {statusLabel[h.status] || h.status}{h.errorCode ? ` · Error ${h.errorCode}` : ""}</p>)}</details> : null}
                <small>{m.direction === "out" && <span>{m.automatic ? "NOT · Automático" : `${agentDisplayName(m.senderName)} · NOT`} · </span>}{time(m.createdAt)}{m.direction === "out" && <span className={styles.delivery} data-error={["unknown", "failed", "undelivered"].includes(m.status)}>{["delivered", "read"].includes(m.status) && <Icon name="check" size={12} />}{statusLabel[m.status] || m.status}</span>}</small>
              </div>
            </Fragment>)}
          </div>
          {awayFromLatest && <button className={styles.latest} onClick={jumpToLatest}><IconLabel name="chevronDown">Ir al último mensaje</IconLabel></button>}
          </div>
          <form className={styles.composer} onSubmit={e => { e.preventDefault(); if (canCompose && !busy) void send(); }}>
            {composeReason && <button type="button" className={styles.composeNotice} onClick={() => openPanel("details")}><IconLabel name="alert">{composeReason}</IconLabel><Icon name="chevronRight" size={14} /></button>}
            <div className={styles.composeRow}>
              <button type="button" className={styles.iconButton} aria-label="Respuestas rápidas" title="Respuestas rápidas" disabled={!canCompose || busy} onClick={() => openPanel("replies")}><Icon name="chat" size={21} /></button>
              <textarea ref={editor} aria-label="Respuesta por WhatsApp" placeholder={canCompose ? "Escribe un mensaje…" : "Respuesta no disponible"} rows={1} maxLength={1600} value={draft}
                onFocus={() => setEditorFocused(true)} onBlur={() => setEditorFocused(false)}
                onChange={e => setDrafts(previous => ({ ...previous, [selected]: e.target.value }))}
                onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !e.nativeEvent.isComposing && canCompose && !busy) { e.preventDefault(); void send(); } }}
                disabled={!canCompose} readOnly={busy} />
              <button className={styles.send} aria-label={busy ? "Enviando respuesta" : "Enviar respuesta"} title="Enviar respuesta" type="submit" disabled={busy || !draft.trim() || draft.length > 1600 || !canCompose}
                onPointerDown={e => { if (document.activeElement === editor.current) e.preventDefault(); }}>
                {busy ? <span className={styles.sending} aria-hidden="true" /> : <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m4 4 17 8-17 8 3-8-3-8Z M7 12h14" /></svg>}
              </button>
            </div>
            {draft.length >= 1400 && <small className={styles.composeHint}>{draft.length}/1600 caracteres</small>}
          </form>
          <WhatsAppPanel viewKey={`${panel}:${choosingOrder}`} open={panel !== null} title={panel === "customer" ? "Ficha del cliente" : panel === "order" ? "Pedido de esta conversación" : panel === "replies" ? "Respuestas rápidas" : "Detalles de la conversación"} onClose={() => setPanel(null)} footer={panel === "order" && (choosingOrder || !thread.orderId) && orderId && orderId !== thread.orderId ? <button className={styles.primaryButton} disabled={busy} onClick={() => void panelAction("link", { orderId })}>Vincular {allContextOrders.find(o => o.id === orderId)?.orderNum || "pedido seleccionado"}</button> : undefined}>
            {error && <p className={styles.panelError} role="alert">{error}</p>}
            {panel === "customer" && <WhatsAppCustomerCard key={thread.id + (customer.data?.selectedKey || "")} data={customer.data} loading={customer.loading} error={customer.error} saving={customer.saving} busy={busy} linkedOrderId={thread.orderId} onRefresh={() => void customer.refresh()} onSelect={key => void customer.select(key)} onOpenOrder={id => { setPanel(null); onOpenOrder(id); }} onLinkOrder={id => void panelAction("link", { orderId: id })} onFindOrder={() => openPanel("order")} editDraft={customerEdits[customer.data?.profile?.key || ""]} onEditDraft={edit => {
              const key = customer.data?.profile?.key; if (!key) return;
              setCustomerEdits(previous => { const next = { ...previous }; if (edit) next[key] = edit; else delete next[key]; return next; });
            }} onSave={async patch => {
              const key = customer.data?.profile?.key; if (!key) return;
              if (await customer.saveProfile(key, patch)) setCustomerEdits(previous => { const next = { ...previous }; delete next[key]; return next; });
            }} />}
            {panel === "order" && <>
              {linkedOrder && !choosingOrder && <div className={styles.orderCard}><strong>{linkedOrder.orderNum}</strong><span>{linkedOrder.customerName}</span><div className={styles.orderFacts}><span>${(linkedOrder.totalCents / 100).toFixed(2)}</span><span>{linkedOrder.paymentStatus === "paid" ? "Pagado" : linkedOrder.paymentStatus === "refunded" ? "Reembolsado" : "Pago pendiente"}</span><span>{linkedOrder.fulfillment === "delivery" ? "Delivery" : "Recogida"}</span><span>{linkedOrder.cancelledAt ? "Cancelado" : ["Recibido", "En preparación", "Listo", "En reparto", "Entregado"][linkedOrder.status] || "Pendiente"}</span>{!!linkedOrder.balanceDueCents && linkedOrder.balanceDueCents > 0 && <span>Saldo: ${(linkedOrder.balanceDueCents / 100).toFixed(2)}</span>}</div><p>{linkedOrder.confirmedDate ? `Fecha confirmada: ${new Date(`${linkedOrder.confirmedDate}T12:00:00`).toLocaleDateString("es", { day: "numeric", month: "long" })}` : "Fecha pendiente de confirmar"}</p><p>{linkedOrder.items.map(i => `${i.qty} × ${i.name}`).join(" · ")}</p><button className={styles.primaryButton} onClick={() => { setPanel(null); onOpenOrder(linkedOrder.id); }}>Gestionar pedido</button><div className={styles.orderTools}><button onClick={() => { setPanel(null); onOpenOrder(linkedOrder.id, "editar"); }} disabled={!!linkedOrder.cancelledAt}><IconLabel name="edit">Editar pedido</IconLabel></button><button onClick={() => { setPanel(null); onOpenOrder(linkedOrder.id, "pago"); }}><IconLabel name="card">Pago y saldo</IconLabel></button></div></div>}
              {thread.orderId && !linkedOrder && !choosingOrder && <button className={styles.primaryButton} onClick={() => { setPanel(null); onOpenOrder(thread.orderId!); }}>Abrir {thread.orderNum}</button>}
              {thread.orderId && !choosingOrder && <button className={styles.textButton} onClick={() => setChoosingOrder(true)}>Cambiar pedido vinculado</button>}
              {(choosingOrder || !thread.orderId) && <>
              <label className={styles.searchOrder}>Buscar pedido<input aria-label="Buscar pedido para vincular" placeholder="Número, cliente o teléfono" value={orderSearch} onChange={e => setOrderSearch(e.target.value)} /></label>
              <p className={styles.hint}>{orderSearch ? "Resultados de búsqueda" : "Coincidencias con el teléfono del cliente"}. Comprueba el nombre antes de vincular.</p>
              <div className={styles.orderChoices}>{choices.map(o => <button type="button" key={o.id} aria-pressed={orderId === o.id} onClick={() => setOrderId(o.id)}><div><strong>{o.orderNum}</strong><span>{o.customerName} · ${(o.totalCents / 100).toFixed(2)}</span></div>{orderId === o.id ? <Icon name="check" /> : <Icon name="plus" size={17} />}</button>)}{choices.length === 0 && <p className={styles.hint}>No hay coincidencias entre los pedidos cargados. Prueba con la referencia o el nombre.</p>}</div>
              {thread.orderId && <button className={styles.textButton} onClick={() => { setChoosingOrder(false); setOrderId(thread.orderId!); }}>Volver al pedido vinculado</button>}
              </>}
              {thread.orderId && !choosingOrder && <button className={styles.textButton} disabled={busy} onClick={() => void panelAction("unlink")}>Desvincular pedido</button>}
            </>}
            {panel === "replies" && <WhatsAppQuickReplies key={thread.id} name={thread.name} order={linkedOrder} locale={locale} onLocale={value => setReplyLocales(previous => ({ ...previous, [selected]: value }))} draft={draft} disabledReason={busy ? "Espera a que termine la acción en curso." : canCompose ? "" : composeReason} onInsert={insertReply} />}
            {panel === "details" && <>
              <dl className={styles.contactDetails}><div><dt>Cliente</dt><dd>{thread.name}</dd></div><div><dt>WhatsApp</dt><dd>{thread.phone}</dd></div><div><dt>Atiende</dt><dd>{thread.assignedName ? `${thread.assignedName}${mine ? " (tú)" : ""}` : "Sin asignar"}</dd></div><div><dt>Estado</dt><dd>{thread.status === "resolved" ? "Resuelta" : "Abierta"}</dd></div><div><dt>Tiempo para responder</dt><dd>{openWindow ? `${Math.floor(responseMinutes / 60)} h ${responseMinutes % 60} min` : "Ventana cerrada"}</dd></div></dl>
              {!openWindow && <p className={styles.hint}>Para escribir libremente necesitas una respuesta del cliente en las últimas 24 horas. Puedes iniciar el contacto desde «Coordinar por WhatsApp» en su pedido.</p>}
              {!!thread.sendingId && <p className={styles.panelError}>Hay un envío pendiente de confirmar. Revisa su estado antes de intentar reenviarlo.</p>}
              <div className={styles.detailActions}><button onClick={() => openPanel("order")}><IconLabel name="box">{thread.orderNum || "Vincular un pedido"}</IconLabel><Icon name="chevronRight" size={16} /></button>
                {mine && thread.status === "open" && <button disabled={busy || !!thread.sendingId} onClick={() => void panelAction("release")}><IconLabel name="user">Liberar conversación</IconLabel><small>Dejarla disponible para el equipo</small></button>}
                {!mine && thread.status === "open" && <button disabled={busy || !!thread.sendingId} onClick={() => void panelAction(thread.assignedUid ? "takeover" : "claim")}><IconLabel name="user">{thread.assignedUid ? "Tomar conversación" : "Atender"}</IconLabel><small>{thread.assignedName ? `Pasará de ${thread.assignedName} a ${agent}` : "Asignármela para responder"}</small></button>}
                {thread.status === "resolved" && <button disabled={busy || !!thread.sendingId} onClick={() => void panelAction("reopen")}><IconLabel name="undo">Reabrir conversación</IconLabel></button>}
              </div>
            </>}
          </WhatsAppPanel>
        </>}
      </section>;
  const mobileConversation = mobile && selected ? createPortal(<div className={`${styles.workspace} ${styles.selected} ${editorFocused ? styles.composing : ""}`} style={viewportStyle} inert={orderWorkspaceOpen || undefined}>{conversation}</div>, document.body) : null;
  return <>
  <div className={styles.root} inert={mobile && !!selected || undefined}>
    <div className={styles.overview}><div><span>ATENCIÓN AL CLIENTE</span><h2>Una conversación. Todo el contexto.</h2><p>Pedidos, equipo y respuestas en el mismo lugar.</p></div><PushToggle /></div>
    {config && <p className={styles.automationNotice}>{config.orderAutomationEnabled ? "Avisos de pedidos habilitados; cada envío requiere consentimiento y aprobación vigente de todas las plantillas." : "Avisos automáticos de pedidos desactivados. La atención manual sigue disponible."}</p>}
    {entryMessage && <div className={styles.notice} role="status">{entryMessage}{entryOrderId && <p><button type="button" className={styles.primaryButton} onClick={() => onOpenOrder(entryOrderId)}>Abrir pedido para coordinar</button></p>}{config?.phone && <p>Número de NOT: <strong>{config.phone}</strong></p>}</div>}
    {config && !config.ready && <div className={styles.setup}>
      <Image src="/mascot.svg" alt="" width={52} height={52} />
      <div><strong>La bandeja está preparada. Falta conectar el número.</strong><p>Registra el número de NOT en WhatsApp desde Twilio y vincula la cuenta de Meta. Cuando se complete, aquí llegarán las conversaciones de los tres dispositivos.</p>
      <ol><li>{config.credentials ? "Conexión con Twilio configurada." : "Conectar la cuenta de Twilio."}</li><li>{config.sender ? `Número seleccionado: ${config.phone}.` : "Registrar el número como remitente de WhatsApp."}</li><li>{config.enabled ? "WhatsApp habilitado." : "Completar la activación y comprobar un mensaje real."}</li></ol>
      <a href="https://www.twilio.com/docs/whatsapp/self-sign-up" target="_blank" rel="noreferrer">Abrir guía de activación</a>
      <details><summary>Datos para conectar la bandeja</summary><p>En el remitente de WhatsApp de Twilio, configura estas direcciones con método POST:</p><label>Mensajes entrantes<input readOnly value={config.incomingUrl} onFocus={e => e.currentTarget.select()} /></label><label>Estado de los mensajes<input readOnly value={config.statusUrl} onFocus={e => e.currentTarget.select()} /></label></details></div>
    </div>}

    {!selected && retry}
    <div className={styles.workspace} style={viewportStyle}>{conversations}{!mobile && conversation}</div>
  </div>
  {mobileConversation}
  </>;
}



function ChatAttachment({ thread, message, index }: { thread: string; message: string; index: number }) {
  const { getToken } = useAuth();
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [media, setMedia] = useState<{ url: string; image: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let url = "";
    setMedia(null);
    setFailed(false);
    async function load(signal: AbortSignal) {
      const token = await getToken();
      signal.throwIfAborted();
      if (!token) throw new Error();
      const params = new URLSearchParams({ thread, message, index: String(index) });
      const response = await fetch("/api/admin/whatsapp/media?" + params, {
        headers: { Authorization: "Bearer " + token }, signal, cache: "no-store"
      });
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      if (signal.aborted) return;
      url = URL.createObjectURL(blob);
      setMedia({ url, image: /^image\/(jpeg|png|gif|webp|avif)$/i.test(blob.type) });
    }
    void whatsappRequest(load, { parent: controller.signal, timeout: 30000 }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [open, thread, message, index, attempt, getToken]);
  if (!open) return <button type="button" onClick={() => setOpen(true)}>Ver adjunto {index + 1}</button>;
  if (failed) return <div>No se pudo cargar el archivo. <button type="button" onClick={() => setAttempt(n => n + 1)}>Reintentar</button></div>;
  if (!media) return <small>Cargando adjunto…</small>;
  return <div>
    {media.image && (
      // This URL refers to an authenticated attachment held in the browser.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={media.url} alt={"Foto recibida " + (index + 1)} style={{ maxWidth: "100%", height: "auto" }} />
    )}
    <a href={media.url} download={"adjunto-" + (index + 1)}>Descargar adjunto</a>
  </div>;
}

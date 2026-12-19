"use client";
import { orderDeliveryWindow, orderTimeWindowLabel } from "@/lib/serviceSchedule";
import { useRef, useState } from "react";
import type { Order } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import { type CoordinationPreview } from "@/lib/whatsappCoordination";
import { inboxOrderHref } from "@/lib/whatsappWorkspace";
import { telHref } from "@/lib/phone";
import { IconLabel } from "@/components/ui/Icon";
import styles from "./orderContactActions.module.css";

const labels: Record<string, string> = { accepted: "Aceptado por WhatsApp", queued: "Mensaje en cola", sending: "Envío en curso", sent: "Mensaje enviado", delivered: "Mensaje entregado", read: "Mensaje leído", failed: "El mensaje no se envió", undelivered: "El mensaje no se entregó", unknown: "Envío pendiente de confirmar" };
export default function OrderContactActions({ order, onReturnToConversation }: { order: Order; onReturnToConversation?: () => void }) {
  const { getToken } = useAuth();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [preview, setPreview] = useState<CoordinationPreview | null>(null), [result, setResult] = useState<{ status: string; threadId: string } | null>(null);
  const lock = useRef(false), requestId = useRef<string | null>(null);
  const [emailStatus, setEmailStatus] = useState("");
  async function sendInvitation() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setEmailStatus("Enviando correo…");
    try {
      const token = await getToken();
      if (!token) throw new Error("Vuelve a iniciar sesión.");
      const response = await fetch("/api/admin/whatsapp/coordination-email", {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({orderId: order.id}),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      setEmailStatus("Invitación enviada a " + order.customerEmail);
    } catch (e) { setEmailStatus(e instanceof Error ? e.message : "Revisa el historial de correos."); }
    finally { setBusy(false); lock.current = false; }
  }
  const chatHref = result?.threadId ? `/app/admin?s=whatsapp&thread=${result.threadId}` : inboxOrderHref(order);
  async function api(body?: Record<string, unknown>) {
    const token = await getToken();
    if (!token) throw new Error("Vuelve a iniciar sesión para contactar al cliente.");
    const response = await fetch(`/api/admin/whatsapp/coordinate${body ? "" : `?orderId=${encodeURIComponent(order.id)}`}`, {
      method: body ? "POST" : "GET", cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "No se pudo comprobar el mensaje.");
    return data;
  }
  async function prepare() {
    if (lock.current) return;
    lock.current = true; setOpen(true); setBusy(true); setError(""); setPreview(null);
    try { setPreview(await api()); requestId.current = null; setResult(null); }
    catch (error) { setError(error instanceof Error ? error.message : "No se pudo cargar el mensaje."); }
    finally { lock.current = false; setBusy(false); }
  }
  async function send() {
    if (lock.current || !preview?.canSend) return;
    lock.current = true; setBusy(true); setError("");
    requestId.current ||= crypto.randomUUID();
    try {
      const response = await api({ orderId: order.id, previewKey: preview.previewKey, requestId: requestId.current });
      setResult(response); setPreview({ ...preview, canSend: false });
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se pudo confirmar el envío. Actualiza el estado antes de reintentar.");
      setPreview({ ...preview, canSend: false });
    } finally { lock.current = false; setBusy(false); }
  }
  const fixed = orderDeliveryWindow(order);
  return <section className={styles.section} aria-label="Contactar al cliente">
    {fixed && <p>Horario de reparto · {orderTimeWindowLabel(order)}</p>}
    <div className={styles.buttons}>
      {!fixed && <button type="button" className="btn btn-terracotta" disabled={busy} onClick={() => void prepare()}><IconLabel name="chat" size={16}>Coordinar por WhatsApp</IconLabel></button>}
      {onReturnToConversation ? <button type="button" className="btn" onClick={onReturnToConversation}>Volver al chat</button> : order.customerPhone && <a className="btn" href={chatHref}>Ver conversación</a>}
      {telHref(order.customerPhone) && <a className="btn" href={telHref(order.customerPhone)!}><IconLabel name="phone" size={15}>Llamar</IconLabel></a>}
      {!fixed && order.customerEmail && <button type="button" className="btn" disabled={busy} onClick={() => void sendInvitation()}><IconLabel name="mail" size={15}>Enviar invitación por correo</IconLabel></button>}
    </div>
    {emailStatus && <p role="status">{emailStatus}</p>}
    {!fixed && open && <div className={styles.preview}>
      <div className={styles.heading}><strong>Mensaje para {order.customerName}</strong><button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>Cerrar</button></div>
      {busy && <p role="status">{preview ? "Enviando…" : "Comprobando mensaje…"}</p>}
      {preview && <>
        <p className={styles.meta}>Idioma del cliente: <strong>{preview.locale === "en" ? "English" : preview.locale === "es" ? "Español" : "Sin indicar"}</strong>{preview.phone && ` · ${preview.phone}`}</p>
        {preview.body && <blockquote lang={preview.locale || undefined}>{preview.body}</blockquote>}
        {preview.reason && <p role="status">{preview.reason}</p>}
        {(result?.status || preview.lastStatus) && <p role="status"><strong>{labels[result?.status || preview.lastStatus || ""] || "Revisa el estado en la conversación"}.</strong>{["accepted", "queued", "sent", "delivered", "read"].includes(result?.status || preview.lastStatus || "") && " Cuando el cliente responda, podrás seguir hablando en la bandeja de WhatsApp."}</p>}
        {preview.canSend && <><p>Este mensaje inicia el contacto aunque el cliente no te haya escrito.</p><button type="button" className="btn btn-terracotta" disabled={busy} onClick={() => void send()}>Enviar por WhatsApp</button></>}
      </>}
      {error && <p role="alert">{error}</p>}
      {!busy && (!preview?.canSend || error) && <button type="button" className="btn" onClick={() => void prepare()}>Actualizar estado</button>}
    </div>}
  </section>;
}

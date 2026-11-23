"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { Order } from "@/lib/types";

type CustomerLink = { url: string; orderId: string; kind: "manual" | "guest" | "account"; expiresAt: number | null; locale: "es" | "en" };
// Memory only: reopening the order in this tab can reuse the same link. Never
// persist private access links in localStorage, analytics or customer records.
const links = new Map<string, { value: CustomerLink; until: number }>();
let cacheOwner: string | null = null;
function cached(uid: string, key: string) {
  if (cacheOwner !== uid) { links.clear(); cacheOwner = uid; }
  for (const [id, entry] of links) if (entry.until <= Date.now()) links.delete(id);
  return links.get(key)?.value ?? null;
}
function validLink(value: unknown, id: string): value is CustomerLink {
  if (!value || typeof value !== "object") return false;
  const data = value as CustomerLink;
  if (data.orderId !== id || !["manual", "guest", "account"].includes(data.kind) || !["es", "en"].includes(data.locale)) return false;
  if (data.expiresAt !== null && (!Number.isFinite(data.expiresAt) || data.expiresAt <= Date.now())) return false;
  try {
    const url = new URL(data.url);
    if (url.protocol !== "https:" || url.username || url.password || !["notacroissant.com", "www.notacroissant.com"].includes(url.host)) return false;
    if (data.kind === "manual") return url.pathname === "/complete-order" && url.hash.startsWith(`#${id}.`) && /^[A-Za-z0-9_-]{43}$/.test(url.hash.slice(id.length + 2));
    if (data.kind === "guest") return url.pathname === "/guest" && /^[A-Za-z0-9_-]{43}$/.test(url.hash.slice(1));
    const next = url.searchParams.get("next");
    if (!next || !next.startsWith("/app/orders?")) return false;
    const target = new URL(next, url.origin);
    return url.pathname === "/login" && target.origin === url.origin && target.pathname === "/app/orders" && target.searchParams.get("order") === id;
  } catch { return false; }
}

/** Kept at the existing workspace integration point; now covers all order types. */
export default function OrderCustomerLink({ order }: { order: Order }) {
  const { user, getToken } = useAuth();
  const uid = user?.uid ?? "";
  const identity = JSON.stringify([order.id, order.userId, order.customerEmail]);
  if (!uid) { links.clear(); cacheOwner = null; return null; }
  return <LinkActions key={`${uid}:${identity}`} uid={uid} cacheKey={identity} order={order} getToken={getToken} />;
}

function LinkActions({ uid, cacheKey, order, getToken }: { uid: string; cacheKey: string; order: Order; getToken: () => Promise<string | null> }) {
  const [link, setLink] = useState<CustomerLink | null>(() => cached(uid, cacheKey));
  const [busy, setBusy] = useState(false), [status, setStatus] = useState(""), [error, setError] = useState("");
  const [emailDraft, setEmailDraft] = useState<string | null>(null);
  const [menu, setMenu] = useState(false), [showUrl, setShowUrl] = useState(false), [replaceNeeded, setReplaceNeeded] = useState(false);
  const inFlight = useRef(false), alive = useRef(true), input = useRef<HTMLInputElement>(null);
  const menuId = useId();
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (showUrl) { input.current?.focus(); input.current?.select(); } }, [showUrl]);

  async function prepare(replaceExisting = false): Promise<CustomerLink | null> {
    const previous = !replaceExisting && cached(uid, cacheKey);
    if (previous) { setLink(previous); return previous; }
    const token = await getToken();
    if (!alive.current) return null;
    if (!token) throw new Error("Sesión expirada. Vuelve a iniciar sesión.");
    const res = await fetch("/api/admin/orders/customer-link", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId: order.id, replaceExisting }), cache: "no-store",
    });
    const data = await res.json();
    if (!alive.current) return null;
    if (data.code === "LINK_EXISTS" || data.code === "LINK_LIMIT") { setReplaceNeeded(true); setError(data.error || "Revisa los enlaces activos antes de revocarlos."); return null; }
    if (!res.ok) throw new Error(data.error || "No se pudo preparar el enlace.");
    if (!validLink(data, order.id)) throw new Error("No se recibió un enlace válido para este pedido.");
    if (links.size >= 50) links.delete(links.keys().next().value!);
    links.set(cacheKey, { value: data, until: Math.min(data.expiresAt ?? Infinity, Date.now() + 30 * 60_000) });
    setLink(data); setReplaceNeeded(false);
    return data;
  }

  async function act(action: "copy" | "send", replaceExisting = false) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setStatus("");
    try {
      // Cached links go straight to the clipboard during the user's click.
      const ready = !replaceExisting && cached(uid, cacheKey);
      const value = ready || await prepare(replaceExisting);
      if (!value || !alive.current) return;
      setLink(value);
      if (action === "send") { setMenu(true); setStatus("Elige dónde enviarlo. Podrás revisar el mensaje antes de enviarlo."); return; }
      try {
        if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
        await navigator.clipboard.writeText(value.url);
        if (alive.current) setStatus("✓ Enlace copiado");
      } catch {
        if (alive.current) { setShowUrl(true); setStatus("El navegador no permite copiar automáticamente. Copia el enlace seleccionado abajo."); input.current?.focus(); input.current?.select(); }
      }
    } catch (err) { if (alive.current) setError(err instanceof Error ? err.message : "No se pudo preparar el enlace."); }
    finally { if (alive.current) { inFlight.current = false; setBusy(false); } }
  }
  const message = link?.locale === "es"
    ? `Hola, este es tu pedido ${order.orderNum} de Not a Croissant. ${link.kind === "manual" ? "Aquí puedes ver los detalles, el estado, la entrega y el pago de tu pedido." : "Aquí puedes consultar tu pedido y completar los pasos pendientes."}\n${link.url}`
    : `Hi! Here is your Not a Croissant order ${order.orderNum}. ${link?.kind === "manual" ? "See your order details, progress, delivery and payment status here." : "View your order and complete any pending steps here."}\n${link?.url ?? ""}`;
  const savedEmail = order.customerEmail?.trim() || "";
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(savedEmail) ? savedEmail : "";
  const manual = order.userId === "manual" && order.source === "manual";

  async function saveVerificationEmail() {
    if (emailDraft === null || inFlight.current) return;
    inFlight.current = true; setBusy(true); setStatus(""); setError("");
    try {
      const token = await getToken();
      if (!alive.current) return;
      if (!token) throw new Error("Sesión expirada. Vuelve a iniciar sesión.");
      const response = await fetch("/api/admin/orders/customer-link", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: order.id, action: "set-verification-email", previousEmail: savedEmail, email: emailDraft }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!alive.current) return;
      if (!response.ok) throw new Error(data.error || "No se pudo guardar el correo.");
      setEmailDraft(null); setStatus("Correo de verificación guardado.");
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : "No se pudo guardar el correo.");
    } finally {
      if (alive.current) { inFlight.current = false; setBusy(false); }
    }
  }

  async function nativeShare() {
    if (!link || inFlight.current || !navigator.share) return;
    inFlight.current = true; setBusy(true); setError(""); setStatus("");
    try {
      // Called directly by a click, not after generating the link (Safari activation).
      await navigator.share({ title: `Not a Croissant · ${order.orderNum}`, text: message });
      if (alive.current) setStatus("Se abrió la opción de compartir. La entrega del mensaje depende de la aplicación elegida.");
    } catch (err) {
      if (alive.current && (err as { name?: string })?.name !== "AbortError") setStatus("Usa WhatsApp, correo o Copiar enlace; este navegador no permite compartir desde aquí.");
    } finally { if (alive.current) { inFlight.current = false; setBusy(false); } }
  }

  return <section className="card" aria-label="Enlace del pedido para el cliente" style={{ padding: 14, marginBottom: 0, display: "grid", gap: 9 }}>
    <strong style={{ fontSize: 14 }}>Compartir pedido con el cliente</strong>
    <small style={{ color: "var(--text-faint)", lineHeight: 1.5 }}>Copia o envía el enlace de seguimiento de este pedido.</small>
    {manual && <>
      <small>{email ? "El cliente verificará su correo para ver los detalles o gestionar el pago." : "Agrega el correo del cliente para que pueda verificar el pedido y gestionar el pago."}</small>
      {emailDraft === null ? <button type="button" className="btn" style={{ justifySelf: "start" }} disabled={busy} onClick={() => setEmailDraft(email)}>{email ? "Corregir correo de verificación" : "Añadir correo de verificación"}</button>
        : <form style={{ display: "grid", gap: 8 }} onSubmit={event => { event.preventDefault(); void saveVerificationEmail(); }}>
          <label>Correo de verificación<input className="field" type="email" autoComplete="off" required maxLength={254} value={emailDraft} disabled={busy} onChange={event => setEmailDraft(event.target.value)} /></label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" className="btn btn-terracotta" disabled={busy}>Guardar correo</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setEmailDraft(null)}>Cancelar</button>
          </div>
        </form>}
    </>}
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button type="button" className="btn btn-terracotta" style={{ flex: 1, minHeight: 44 }} disabled={busy} onClick={() => void act("copy")}>{busy ? "Preparando…" : "Copiar enlace"}</button>
      <button type="button" className="btn" style={{ flex: 1, minHeight: 44 }} disabled={busy} aria-expanded={menu} aria-controls={menuId} onClick={() => menu ? setMenu(false) : void act("send")}>Enviar enlace</button>
    </div>
    {menu && link && <div id={menuId} style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <a className="btn" style={{ minHeight: 44 }} href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
        <a className="btn" style={{ minHeight: 44 }} href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Not a Croissant · ${order.orderNum}`)}&body=${encodeURIComponent(message)}`}>Correo</a>
        {typeof navigator !== "undefined" && typeof navigator.share === "function" && <button type="button" className="btn" disabled={busy} onClick={() => void nativeShare()}>Más opciones…</button>}
      </div>
      <small style={{ color: "var(--text-faint)" }}>Se prepara el mensaje; no se envía automáticamente.</small>
    </div>}
    {link?.kind === "account" && <small>El cliente debe entrar con la cuenta de este pedido.</small>}
    {link?.kind === "manual" && <small>Los enlaces nuevos sirven mientras el pedido siga activo y durante 30 días tras su cierre. Reenviar no invalida los anteriores. Los enlaces antiguos conservan su vencimiento original.</small>}
    {link && <button type="button" className="btn" style={{ justifySelf: "start", fontSize: 12 }} onClick={() => setShowUrl(v => !v)}>{showUrl ? "Ocultar enlace" : "Ver enlace"}</button>}
    {showUrl && link && <label style={{ fontSize: 12 }}>Enlace privado<input ref={input} className="field" aria-label="Enlace privado del pedido" readOnly value={link.url} onFocus={event => event.target.select()} /></label>}
    {(replaceNeeded || link?.kind === "manual") && <button type="button" className="btn" disabled={busy} onClick={() => {
      if (window.confirm("¿Revocar TODOS los enlaces anteriores de este pedido? Dejarán de funcionar. Se creará un enlace nuevo que tendrás que compartir con el cliente. Esta acción no cancela el pedido ni cambia el pago.")) void act("copy", true);
    }}>Reemplazar enlace anterior</button>}
    {status && <p role="status" style={{ fontSize: 12, margin: 0 }}>{status}</p>}
    {error && <p role="alert" style={{ color: "var(--terracotta)", fontSize: 12, margin: 0 }}>{error}</p>}
  </section>;
}

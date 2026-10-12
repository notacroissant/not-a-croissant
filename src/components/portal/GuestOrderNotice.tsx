"use client";
import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
export default function GuestOrderNotice({ orderId }: { orderId?: string }) {
  const { isGuest, profile, user } = useAuth(), { locale } = useI18n(), en = locale === "en";
  const [busy, setBusy] = useState(false), [url, setUrl] = useState(""), [message, setMessage] = useState("");
  if (!isGuest) return null;
  return <aside className="card" style={{ padding: 16, width: "100%", fontSize: 13 }}><strong>{en ? "Your order link" : "El enlace de tu pedido"}</strong><p style={{ lineHeight: 1.5 }}>{en ? `Return from the private link sent to ${profile?.guestContactEmail || "your email"}, even after closing this page.` : `Vuelve desde el enlace privado que recibes en ${profile?.guestContactEmail || "tu correo"}, aunque cierres esta página.`}</p>
    <details><summary style={{ cursor: "pointer", padding: "8px 0", fontWeight: 600 }}>{en ? "Save the link or create an account (optional)" : "Guardar enlace o crear cuenta (opcional)"}</summary>
    {orderId && <button type="button" className="btn" disabled={busy} onClick={async () => { if (!user) return; setBusy(true); setMessage(""); try { const r = await fetch(`/api/guest/link?orderId=${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } }); const data = await r.json(); if (!r.ok || !data.url) throw new Error(); setUrl(data.url); try { await navigator.clipboard.writeText(data.url); setMessage(en ? "Link copied." : "Enlace copiado."); } catch { setMessage(en ? "Copy the link below." : "Copia el enlace que aparece abajo."); } } catch { setMessage(en ? "Could not retrieve the link. Try again." : "No se pudo recuperar el enlace. Inténtalo de nuevo."); } finally { setBusy(false); } }}>{busy ? "…" : en ? "Copy my order link" : "Copiar enlace de mi pedido"}</button>}
    {url && <input className="field" aria-label={en ? "Private order link" : "Enlace privado del pedido"} readOnly value={url} onFocus={e => e.target.select()} />}{message && <p role="status">{message}</p>}
    <p><Link href="/login?next=%2Fapp%2Forders">{en ? "Create an account or sign in (optional)" : "Crear cuenta o iniciar sesión (opcional)"}</Link></p><small>{en ? "After verifying the same email, open your order link to save it to your account." : "Después de verificar el mismo correo, abre el enlace del pedido para guardarlo en tu cuenta."}</small></details></aside>;
}


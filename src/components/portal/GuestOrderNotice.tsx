"use client";
import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
export default function GuestOrderNotice({ orderId }: { orderId?: string }) {
  const { isGuest, profile, user } = useAuth(), { locale } = useI18n(), en = locale === "en";
  const [busy, setBusy] = useState(false), [url, setUrl] = useState(""), [message, setMessage] = useState("");
  if (!isGuest) return null;
  return <aside className="card" style={{ padding: 16, width: "100%", fontSize: 13 }}><strong>{en ? "Need to upload your receipt later?" : "¿Vas a subir el comprobante más tarde?"}</strong><p>{en ? `Your order emails go to ${profile?.guestContactEmail || "your email"}. Open the private link in your email to return and upload your receipt, even after closing this page. You can also save the link below.` : `Los correos del pedido van a ${profile?.guestContactEmail || "tu correo"}. Abre el enlace privado de tu correo para volver y subir el comprobante, aunque cierres esta página. También puedes guardar el enlace de abajo.`}</p>
    {orderId && <button type="button" className="btn" disabled={busy} onClick={async () => { if (!user) return; setBusy(true); setMessage(""); try { const r = await fetch(`/api/guest/link?orderId=${encodeURIComponent(orderId)}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } }); const data = await r.json(); if (!r.ok || !data.url) throw new Error(); setUrl(data.url); try { await navigator.clipboard.writeText(data.url); setMessage(en ? "Link copied." : "Enlace copiado."); } catch { setMessage(en ? "Copy the link below." : "Copia el enlace que aparece abajo."); } } catch { setMessage(en ? "Could not retrieve the link. Try again." : "No se pudo recuperar el enlace. Inténtalo de nuevo."); } finally { setBusy(false); } }}>{busy ? "…" : en ? "Copy my order link" : "Copiar enlace de mi pedido"}</button>}
    {url && <input className="field" aria-label={en ? "Private order link" : "Enlace privado del pedido"} readOnly value={url} onFocus={e => e.target.select()} />}{message && <p role="status">{message}</p>}
    <p><Link href="/login?next=%2Fapp%2Forders">{en ? "Create an account or sign in (optional)" : "Crear cuenta o iniciar sesión (opcional)"}</Link></p><small>{en ? "After verifying the same email, open your order link to save it to your account." : "Después de verificar el mismo correo, abre el enlace del pedido para guardarlo en tu cuenta."}</small></aside>;
}

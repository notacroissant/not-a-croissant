"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
export default function GuestAccessPage() {
  const { user, isGuest, getToken, openGuest, logout } = useAuth();
  const { locale } = useI18n(), router = useRouter(), en = locale === "en";
  const [token, setToken] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { const value = window.location.hash.slice(1); setToken(current => current || value); window.history.replaceState(null, "", "/guest"); }, []);
  async function open(asGuest = false) {
    if (busy) return; setBusy(true); setError("");
    try {
      if (asGuest && user) await logout();
      const auth = asGuest ? null : await getToken();
      const r = await fetch("/api/guest/access", { method: "POST", headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify({ token }) });
      const data = await r.json(); if (!r.ok) throw new Error(data.error);
      if (data.customToken) await openGuest(data.customToken);
      router.replace(`/app/orders?order=${encodeURIComponent(data.orderId)}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <main style={{ maxWidth: 480, margin: "60px auto", padding: 24 }}><h1>{en ? "Your order" : "Tu pedido"}</h1><p>{en ? "Use this private link to view your order and complete payment when it is confirmed." : "Con este enlace privado puedes ver tu pedido y completar el pago cuando esté confirmado."}</p>
    {user && !isGuest && <p>{en ? "Save it to your account using the same verified email, or switch to a guest session." : "Puedes guardarlo en tu cuenta con el mismo correo verificado, o cambiar a una sesión de invitado."}</p>}
    <button className="btn btn-primary" disabled={!token || busy} onClick={() => void open()}>{busy ? "…" : en ? "View my order" : "Ver mi pedido"}</button>
    {user && !isGuest && <button className="btn" disabled={!token || busy} onClick={() => void open(true)}>{en ? "Sign out and open as guest" : "Salir y abrir como invitado"}</button>}
    {error && <p role="alert">{error}</p>}{!token && <p>{en ? "Open the private link in your order email." : "Abre el enlace privado que aparece en el correo de tu pedido."}</p>}
    <p><Link href="/app">{en ? "Back to store" : "Volver a la tienda"}</Link></p></main>;
}

"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import { normalizeLocale } from "@/lib/i18n";
import { customerErrorMessage } from "@/lib/i18n/customerError";
import { localeHref } from "@/lib/seo";

export default function GuestAccessPage() {
  const { loading, getToken, openGuest } = useAuth();
  const { locale } = useI18n(), router = useRouter(), en = locale === "en";
  const [token, setToken] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const started = useRef(false), inFlight = useRef(false);
  useEffect(() => {
    const value = window.location.hash.slice(1);
    setToken(current => current || value);
    const linkedLocale = normalizeLocale(new URLSearchParams(window.location.search).get("lang"));
    window.history.replaceState(null, "", linkedLocale ? `/guest?lang=${linkedLocale}` : "/guest");
  }, []);

  async function open(asGuest = false) {
    if (inFlight.current || !token) return;
    inFlight.current = true; setBusy(true); setError(""); setMismatch(false);
    try {
      const auth = asGuest ? null : await getToken();
      const r = await fetch("/api/guest/access", {
        method: "POST", headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        body: JSON.stringify({ token }),
      });
      const data = await r.json();
      if (!r.ok) {
        if (data.code === "ACCOUNT_MISMATCH") {
          setMismatch(true);
          setError(en ? "Another account is open, or its email is not verified. You can open this order as a guest. This will replace the current session." : "Hay otra cuenta abierta, o su correo aún no está verificado. Puedes abrir este pedido como invitado. Esto cerrará la sesión actual.");
          return;
        }
        throw new Error(customerErrorMessage(data.error, locale, en ? "We couldn't open your order. Please try again." : "No pudimos abrir el pedido. Inténtalo de nuevo."));
      }
      // Validate the link first. A failed link must never sign the customer out.
      if (data.customToken) await openGuest(data.customToken);
      router.replace(data.destination?.startsWith("/app/admin?") ? data.destination : localeHref(`/app/orders?order=${encodeURIComponent(data.orderId)}`, locale));
    } catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }

  useEffect(() => {
    if (loading || !token || started.current) return;
    started.current = true;
    void open();
    // Run once after the existing Firebase session has finished loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, token]);

  return <main className="guest-page">
    <h1>{en ? "Your order" : "Tu pedido"}</h1>
    {busy || (token && !error) ? <p role="status">{en ? "Opening your order…" : "Abriendo tu pedido…"}</p> : <>
      {error && <p role="alert">{error}</p>}
      {token && <button className="btn btn-primary" disabled={busy || loading} onClick={() => void open(mismatch)}>
        {mismatch ? (en ? "Open as guest" : "Abrir como invitado") : (en ? "Try again" : "Volver a intentar")}
      </button>}
      {!token && <p>{en ? "Open the private link in your order email to view your order or upload your payment receipt." : "Abre el enlace privado del correo de tu pedido para verlo o subir el comprobante de pago."}</p>}
    </>}
    <p><Link href="/app">{en ? "Back to store" : "Volver a la tienda"}</Link></p>
  </main>;
}


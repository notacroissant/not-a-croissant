"use client";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/context/I18nContext";
import { choosePrivacy, usePrivacy } from "@/lib/privacyClient";
import { GOOGLE_ANALYTICS_ENABLED } from "@/lib/googleAnalytics";
import Image from "next/image";
import "./cookie-banner.css";

export default function CookieBanner() {
  const { locale } = useI18n(), en = locale === "en";
  const { ready, choice, signal } = usePrivacy();
  const [opened, setOpened] = useState(false), [error, setError] = useState(false);
  const region = useRef<HTMLElement>(null), returnFocus = useRef<HTMLElement | null>(null);
  const visible = ready && (choice === null || opened);
  useEffect(() => {
    const open = () => { returnFocus.current = document.activeElement as HTMLElement; setOpened(true); };
    window.addEventListener("nac:open-privacy", open);
    return () => window.removeEventListener("nac:open-privacy", open);
  }, []);
  useEffect(() => { if (opened) region.current?.focus(); }, [opened]);
  useEffect(() => {
    if (!visible) return;
    function outside(event: MouseEvent) {
      if (!region.current || !(event.target instanceof Node) || region.current.contains(event.target)) return;
      // Dismissal never grants consent; reopened preferences retain the prior choice.
      if (choice === null && !choosePrivacy(false)) { setError(true); return; }
      setError(false); setOpened(false);
    }
    document.addEventListener("click", outside, true);
    return () => document.removeEventListener("click", outside, true);
  }, [visible, choice]);
  const close = () => { setOpened(false); returnFocus.current?.focus(); };
  function choose(analytics: boolean) {
    if (!choosePrivacy(analytics, GOOGLE_ANALYTICS_ENABLED)) { setError(true); return; }
    setError(false); close();
  }
  if (!visible) return null;
  return <section ref={region} className="cookie-banner" role="region" tabIndex={-1}
    aria-labelledby="cookie-title" aria-describedby="cookie-description" onKeyDown={event => { if (event.key === "Escape" && choice !== null) close(); }}>
    <div className="cookie-banner-art" aria-hidden="true"><Image src="/cookie.svg" width={60} height={60} alt="" unoptimized /></div>
    <div className="cookie-banner-copy">
      <h2 id="cookie-title">{en ? "WE HAVE COOKIES. BUT YOU CAN'T EAT THEM." : "TENEMOS COOKIES. PERO NO SE COMEN."}</h2>
      <p className="cookie-banner-joke">{en ? "The good stuff comes out of the oven. These just live in your browser." : "Lo bueno sale del horno. Estas se quedan en tu navegador."}</p>
      <p id="cookie-description">{en
        ? "Essential cookies keep the shop working. Optional analytics measures visits and purchases only with your permission. You can shop either way and change your choice in Cookie preferences."
        : "Las cookies necesarias mantienen la tienda funcionando. La analítica opcional mide visitas y compras solo con tu permiso. Puedes comprar con cualquiera de las dos opciones y cambiar tu elección en Preferencias de cookies."}
        {GOOGLE_ANALYTICS_ENABLED && (en ? " This includes Google Analytics for public page visits." : " Incluye Google Analytics para las visitas a páginas públicas.")}
        {choice === null && (en ? " Tap outside for necessary only." : " Toca fuera para seguir solo con las necesarias.")}</p>
      <a href="/privacy#purchase-measurement">{en ? "Privacy & cookie details" : "Privacidad y cookies"}</a>
      {signal && <p role="status">{en ? "Your browser requests privacy. Optional analytics will stay off." : "Tu navegador pide privacidad. La analítica opcional seguirá desactivada."}</p>}
      {error && <p role="alert">{en ? "We couldn’t save your choice. Optional analytics is off in this tab. You can keep shopping." : "No pudimos guardar tu elección. La analítica opcional está desactivada en esta pestaña. Puedes seguir comprando."}</p>}
    </div>
    <div className="cookie-banner-actions">
      <button type="button" data-cookie-choice="analytics" disabled={signal} onClick={() => choose(true)}>
        <span>{en ? "SURE, WHY NOT?" : "VALE, ¿POR QUÉ NO?"}</span>{" "}
        <span className="cookie-banner-choice-purpose">{en ? "Accept optional analytics" : "Aceptar analítica opcional"}</span>
      </button>
      <button type="button" data-cookie-choice="necessary" onClick={() => choose(false)}>
        <span>{en ? "NO, THANKS" : "NO, GRACIAS"}</span>{" "}
        <span className="cookie-banner-choice-purpose">{en ? "Reject optional analytics" : "Rechazar analítica opcional"}</span>
      </button>
      {opened && choice !== null && <button className="cookie-banner-close" type="button" onClick={close}>{en ? "Keep my choice" : "Mantener mi elección"}</button>}
    </div>
  </section>;
}

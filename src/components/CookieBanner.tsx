"use client";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/context/I18nContext";
import { choosePrivacy, usePrivacy } from "@/lib/privacyClient";
import Mascot from "./Mascot";
import "./cookie-banner.css";

export default function CookieBanner() {
  const { locale } = useI18n(), en = locale === "en";
  const { ready, choice, signal } = usePrivacy();
  const [opened, setOpened] = useState(false), [error, setError] = useState(false);
  const region = useRef<HTMLElement>(null), returnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const open = () => { returnFocus.current = document.activeElement as HTMLElement; setOpened(true); };
    window.addEventListener("nac:open-privacy", open);
    return () => window.removeEventListener("nac:open-privacy", open);
  }, []);
  useEffect(() => { if (opened) region.current?.focus(); }, [opened]);
  const close = () => { setOpened(false); returnFocus.current?.focus(); };
  function choose(analytics: boolean) {
    if (!choosePrivacy(analytics)) { setError(true); return; }
    setError(false); close();
  }
  if (!ready || (choice !== null && !opened)) return null;
  return <section ref={region} className="cookie-banner" role="region" tabIndex={-1}
    aria-labelledby="cookie-title" aria-describedby="cookie-description" onKeyDown={event => { if (event.key === "Escape" && choice !== null) close(); }}>
    <div className="cookie-banner-art" aria-hidden="true"><Mascot size={72} title="" /></div>
    <div className="cookie-banner-copy">
      <h2 id="cookie-title">{en ? "We have cookies. We just don’t sell them." : "Tenemos cookies, pero no las vendemos."}</h2>
      <p className="cookie-banner-joke">{en ? "Medialunas are our thing." : "Lo nuestro son las medialunas."}</p>
      <p id="cookie-description">{en
        ? "We use essential cookies and storage to keep the shop working. With your permission, we also measure visits and purchases to improve it. You can shop either way."
        : "Usamos cookies y almacenamiento necesarios para que la tienda funcione. Si nos das permiso, también medimos visitas y compras para mejorarla. Puedes comprar con cualquiera de las dos opciones."}</p>
      <a href="/privacy#purchase-measurement">{en ? "Privacy & cookie details" : "Privacidad y cookies"}</a>
      {signal && <p role="status">{en ? "Your browser requests privacy. Optional analytics will stay off." : "Tu navegador pide privacidad. La analítica opcional seguirá desactivada."}</p>}
      {error && <p role="alert">{en ? "We couldn’t save your choice. Optional analytics is off in this tab. You can keep shopping." : "No pudimos guardar tu elección. La analítica opcional está desactivada en esta pestaña. Puedes seguir comprando."}</p>}
    </div>
    <div className="cookie-banner-actions">
      <button type="button" disabled={signal} onClick={() => choose(true)}>{en ? "Accept analytics" : "Aceptar analítica"}</button>
      <button type="button" onClick={() => choose(false)}>{en ? "Necessary only" : "Solo necesarias"}</button>
      {opened && choice !== null && <button className="cookie-banner-close" type="button" onClick={close}>{en ? "Keep my choice" : "Mantener mi elección"}</button>}
    </div>
  </section>;
}

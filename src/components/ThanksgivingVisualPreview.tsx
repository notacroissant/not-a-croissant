"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useI18n } from "@/context/I18nContext";

// This branch is a visual review only. No coupon, order, payment, cart or database mutations.
// The server also gates this component to this exact Vercel preview branch, never production.
const PreviewContext = createContext(false);
const PUBLIC_PATHS = new Set(["/", "/app"]);

export function ThanksgivingVisualPreview({ children, enabled, imageUrl }: { children: ReactNode; enabled: boolean; imageUrl: string }) {
  const pathname = usePathname();
  const { locale } = useI18n();
  const es = locale === "es";
  const visible = enabled && PUBLIC_PATHS.has(pathname);
  const dialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    document.body.classList.toggle("nac-thanksgiving-active", visible);
    return () => document.body.classList.remove("nac-thanksgiving-active");
  }, [visible]);
  useEffect(() => { if (!visible) dialog.current?.close(); }, [visible]);
  const close = () => dialog.current?.close();
  const open = () => { setNotice(false); dialog.current?.showModal(); };
  return <PreviewContext.Provider value={visible}>
    {visible && <>
      <p className="nac-tg-preview-note">{es ? "VISTA PREVIA DEL DISEÑO · La reserva de esta promo es una simulación" : "DESIGN PREVIEW · This offer's reservation is a simulation"}</p>
      <button type="button" className="nac-tg-strip" onClick={open} aria-haspopup="dialog" aria-controls="nac-tg-dialog">
        <span className="nac-tg-leaf" aria-hidden="true" />
        <span><strong>{es ? "THANKSGIVING BOX · 12 medialunas por $35" : "THANKSGIVING BOX · 12 medialunas for $35"}</strong><small>+ delivery</small></span>
        <span className="nac-tg-strip-action">{es ? "Ver promo" : "View offer"}<span aria-hidden="true"> ↗</span></span>
      </button>
      <dialog id="nac-tg-dialog" ref={dialog} className="nac-tg-dialog" aria-labelledby="nac-tg-title" aria-describedby="nac-tg-contents" onClose={() => setNotice(false)} onClick={event => {
        if (event.target !== event.currentTarget) return;
        const r = event.currentTarget.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close();
      }}>
        <button type="button" className="nac-tg-close" onClick={close} aria-label={es ? "Cerrar promoción" : "Close offer"}>×</button>
        <div className="nac-tg-dialog-grid">
          <div className="nac-tg-image">
            {/* Existing real site photograph, not a claim about the exact box assortment. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl} alt={es ? "Nuestras medialunas artesanales" : "Our handmade medialunas"} width={600} height={750} loading="lazy" />
            <span className="nac-tg-photo-label">NOT A CROISSANT™ · NYC</span>
          </div>
          <div className="nac-tg-copy">
            <p className="nac-tg-eyebrow">THANKSGIVING 2026</p>
            <h2 id="nac-tg-title">NOT YOUR ORDINARY<br /><em>THANKSGIVING.</em></h2>
            <p className="nac-tg-intro">{es ? "Lleva algo diferente a la mesa." : "Bring something different to the table."}</p>
            <p id="nac-tg-contents" className="nac-tg-contents">{es ? "6 clásicas + 6 rellenas" : "6 classic + 6 filled"}</p>
            <p className="nac-tg-price"><strong>$35</strong><span>+ delivery</span></p>
            <p className="nac-tg-flavor">{es ? "Rellenas de dulce de leche" : "Dulce de leche filling"}</p>
            <p className="nac-tg-delivery"><strong>{es ? "Entrega exclusiva el 26 de noviembre." : "Delivery exclusively on November 26."}</strong><br />{es ? "Manhattan y Brooklyn, sujeto a confirmación de cobertura y disponibilidad antes del pago." : "Manhattan and Brooklyn, subject to coverage and availability confirmation before payment."}</p>
            <button type="button" className="nac-tg-cta" onClick={() => setNotice(true)}>{es ? "RESERVAR MI CAJA" : "PRE-ORDER MY BOX"}<span aria-hidden="true"> →</span></button>
            {notice && <div className="nac-tg-notice" role="status">{es ? "Así se verá el botón de reserva. Esta es una prueba visual: no se ha creado ningún pedido, no se ha cambiado tu carrito y no se ha realizado ningún cobro." : "This is how the reservation button will look. This is a visual preview: no order was created, your cart was not changed and no payment was made."}</div>}
            <p className="nac-tg-terms">{es ? "Delivery aparte. No acumulable con otros códigos. Revisarás el total antes de pagar." : "Delivery extra. Cannot be combined with other codes. Review your total before paying."}</p>
            <button type="button" className="nac-tg-dismiss" onClick={close}>{es ? "Seguir mirando" : "Keep browsing"}</button>
          </div>
        </div>
      </dialog>
    </>}
    {children}
  </PreviewContext.Provider>;
}

export function ThanksgivingPreviewTitle({ title, punch }: { title: string; punch: string }) {
  const active = useContext(PreviewContext);
  const { locale } = useI18n();
  return <><span>{active ? locale === "es" ? "UN THANKSGIVING" : "NOT YOUR ORDINARY" : title}</span><em className="landing-hero-punch">{active ? locale === "es" ? "DIFERENTE." : "THANKSGIVING." : punch}</em></>;
}
export function ThanksgivingPreviewSubtitle({ text }: { text: string }) {
  const active = useContext(PreviewContext);
  const { locale } = useI18n();
  return <>{active ? locale === "es" ? "Lleva algo diferente a la mesa." : "Bring something different to the table." : text}</>;
}

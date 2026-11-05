"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { useI18n } from "@/context/I18nContext";
import { MAX_QTY } from "@/lib/catalog";
import { selectPromotionLink, usePromotionLink } from "@/lib/promotionLinkClient";
import { localeHref } from "@/lib/seo";
import { THANKSGIVING } from "@/lib/thanksgiving";
import "./ThanksgivingCampaign.css";

interface Offer { active: true; code: string; priceCents: number; date: string; expiresAt: number; now: number; imageUrl: string }
async function readOffer(signal?: AbortSignal): Promise<Offer | null> {
  const res = await fetch("/api/campaigns/thanksgiving", { cache: "no-store", signal });
  if (!res.ok) return null;
  const value = await res.json();
  return value.active === true && value.code === THANKSGIVING.code && value.priceCents === 3500
    && value.date === THANKSGIVING.date && Number.isFinite(value.expiresAt) && Number.isFinite(value.now)
    && value.expiresAt > value.now && typeof value.imageUrl === "string" ? value as Offer : null;
}

export default function ThanksgivingCampaign() {
  const pathname = usePathname();
  const visibleRoute = pathname === "/" || pathname === "/app";
  const router = useRouter();
  const { locale } = useI18n();
  const es = locale === "es";
  const { qty, setCart, setPreferredDate, setFulfillment, setTimeSlot } = useCart();
  const promotion = usePromotionLink();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const close = useCallback(() => { dialog.current?.close(); setOpen(false); trigger.current?.focus(); }, []);

  useEffect(() => {
    if (!visibleRoute) return;
    const controller = new AbortController();
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      try {
        const next = await readOffer(controller.signal);
        if (controller.signal.aborted) return;
        setOffer(next);
        if (expiry) clearTimeout(expiry);
        // Use the server's remaining time, not the visitor's timezone or clock.
        if (next) expiry = setTimeout(() => setOffer(null), Math.min(next.expiresAt - next.now, 2_147_000_000));
      } catch { if (!controller.signal.aborted) setOffer(null); }
    };
    void refresh();
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    const interval = setInterval(onVisible, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    return () => { controller.abort(); clearInterval(interval); if (expiry) clearTimeout(expiry); document.removeEventListener("visibilitychange", onVisible); };
  }, [visibleRoute]);

  useEffect(() => {
    if (!offer || !visibleRoute) return;
    document.body.classList.add("nac-thanksgiving-season");
    return () => document.body.classList.remove("nac-thanksgiving-season");
  }, [offer, visibleRoute]);

  useEffect(() => {
    const node = dialog.current;
    if (!open || !node || !visibleRoute) return;
    node.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { if (node.open) node.close(); document.body.style.overflow = previousOverflow; };
  }, [open, visibleRoute]);

  async function addBox() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true); setError("");
    try {
      const current = await readOffer();
      if (!current) { setOffer(null); throw new Error(es ? "Esta promoción ya no está disponible. Puedes seguir pidiendo del menú habitual." : "This offer is no longer available. You can still order from our regular menu."); }
      const cf = (qty.cf || 0) + 0.5, dl = (qty.dl || 0) + 6;
      if (cf > MAX_QTY || dl > MAX_QTY) throw new Error(es ? "Tu carrito alcanzó el máximo de esta variedad." : "Your cart has reached the maximum quantity for this variety.");
      setCart({ ...qty, cf, dl });
      setPreferredDate(THANKSGIVING.date); setFulfillment("delivery"); setTimeSlot(null);
      selectPromotionLink(THANKSGIVING.code);
      setAdded(true); close();
      router.push(localeHref("/app", locale));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : es ? "No pudimos comprobar la oferta. Inténtalo de nuevo." : "We could not check the offer. Please try again.");
    } finally { submitting.current = false; setBusy(false); }
  }

  if (!visibleRoute || (!offer && !open)) return null;
  const selected = promotion.code === THANKSGIVING.code;
  return <>
    {offer && <aside className="tg-banner" aria-label={es ? "Promoción de Thanksgiving" : "Thanksgiving offer"}>
      <span className="tg-leaf" aria-hidden="true" />
      <div className="tg-banner-copy">
        <strong>THANKSGIVING BOX <span>· 12 {es ? "medialunas por" : "medialunas for"} $35</span></strong>
        <span>{selected || added ? (es ? "Promo seleccionada · descuento al finalizar · delivery aparte" : "Offer selected · discount at checkout · delivery extra") : (es ? "6 clásicas + 6 dulce de leche · delivery aparte" : "6 classic + 6 dulce de leche · delivery extra")}</span>
      </div>
      <button ref={trigger} type="button" className="tg-banner-link" aria-haspopup="dialog" onClick={() => { setError(""); setOpen(true); }}>
        {es ? "Ver promo" : "View offer"}<span aria-hidden="true"> ↗</span>
      </button>
    </aside>}
    <dialog ref={dialog} className="tg-dialog" aria-labelledby="tg-title" aria-describedby="tg-description"
      onCancel={() => setOpen(false)} onClose={() => setOpen(false)} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="tg-dialog-inner">
        <button type="button" className="tg-close" onClick={close} aria-label={es ? "Cerrar promoción" : "Close offer"}>×</button>
        <div className="tg-photo">
          {offer?.imageUrl && <Image src={offer.imageUrl} alt={es ? "Nuestras medialunas artesanales" : "Our handmade medialunas"} width={720} height={440} unoptimized />}
          <span className="tg-photo-label">HANDMADE IN NYC</span>
        </div>
        <div className="tg-content">
          <p className="tg-eyebrow">NOT A CROISSANT™ · THANKSGIVING EDITION</p>
          <h2 id="tg-title">NOT YOUR ORDINARY <em>Thanksgiving.</em></h2>
          <p id="tg-description" className="tg-intro">{es ? "Lleva algo diferente a la mesa." : "Bring something different to the table."}</p>
          <div className="tg-box-details"><div><strong>{es ? "6 clásicas + 6 dulce de leche" : "6 classic + 6 dulce de leche"}</strong><span>{es ? "12 medialunas para compartir" : "12 medialunas to share"}</span></div><div className="tg-price">$35<small>{es ? "+ delivery" : "+ delivery"}</small></div></div>
          <p className="tg-delivery"><strong>{es ? "Delivery el 26 de noviembre de 2026" : "Delivery November 26, 2026"}</strong><br />Manhattan &amp; Brooklyn · {es ? "sujeto a confirmación de cobertura." : "subject to coverage confirmation."}</p>
          <p className="tg-fine">{es ? "Reservas hasta el 24 de noviembre, hora de Nueva York, sujetas a disponibilidad. Confirmamos el delivery antes del pago." : "Pre-orders through November 24, New York time, subject to availability. We confirm delivery before payment."}</p>
          <p className="tg-cart-note">{es ? "Conservamos tu carrito. Al añadir la caja, todo el pedido se solicitará para delivery el 26 de noviembre. Los extras se cobran aparte." : "We keep your cart. Adding the box requests November 26 delivery for the entire order. Extras are charged separately."}</p>
          {promotion.code && !selected && <p className="tg-fine">{es ? "Esta oferta sustituirá la promoción seleccionada; no son acumulables." : "This offer replaces your selected promotion; offers cannot be combined."}</p>}
          {error && <p className="tg-error" role="alert">{error}</p>}
          {!offer && !error && <p className="tg-error" role="status">{es ? "La promoción ya no está disponible." : "This offer is no longer available."}</p>}
          <button type="button" className="tg-cta" disabled={busy || !offer} onClick={() => void addBox()}>{busy ? (es ? "COMPROBANDO…" : "CHECKING…") : (es ? "RESERVAR MI CAJA" : "PRE-ORDER MY BOX")}<span aria-hidden="true"> →</span></button>
          <p className="tg-fine tg-review-note">{es ? "Revisarás el pedido antes de enviarlo. Añadir la caja no crea un pedido ni reserva cupo." : "Review your order before submitting. Adding the box does not place an order or reserve availability."}</p>
          <button type="button" className="tg-continue" onClick={close}>{es ? "Seguir mirando" : "Keep browsing"}</button>
        </div>
      </div>
    </dialog>
  </>;
}

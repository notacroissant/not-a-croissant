"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useI18n } from "@/context/I18nContext";
import "./ThanksgivingBanner.css";

type Offer = { available: true; code: string; price: number; deliveryDate: string };

export default function ThanksgivingBanner() {
  const { locale } = useI18n();
  const es = locale === "es";
  const [offer, setOffer] = useState<Offer | null>(null);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch("/api/campaigns/thanksgiving-banner", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Campaign unavailable");
        const data = await response.json();
        if (active) setOffer(data.available === true ? (data as Offer) : null);
      } catch {
        if (active) setOffer(null);
      }
    };
    void refresh();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open, offer]);

  useEffect(() => {
    if (!offer) setOpen(false);
  }, [offer]);

  if (!offer) return null;

  return (
    <>
      <button
        type="button"
        className="nac-thanks-banner"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={es ? "Ver la oferta especial de Thanksgiving" : "View our Thanksgiving special"}
      >
        <span className="nac-thanks-banner__label">
          {es ? "THANKSGIVING · EDICIÓN ESPECIAL" : "THANKSGIVING · LIMITED EDITION"}
        </span>
        <span className="nac-thanks-banner__price">
          {es ? "12 medialunas por $35" : "12 medialunas for $35"}
        </span>
        <span className="nac-thanks-banner__action">
          {es ? "6 clásicas + 6 rellenas · Ver oferta" : "6 classic + 6 filled · See offer"}
          <span aria-hidden="true"> ↗</span>
        </span>
      </button>

      <dialog
        ref={dialog}
        className="nac-thanks-dialog"
        aria-labelledby="nac-thanks-title"
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === dialog.current) setOpen(false);
        }}
      >
        <div className="nac-thanks-card">
          <button
            type="button"
            className="nac-thanks-close"
            onClick={() => setOpen(false)}
            aria-label={es ? "Cerrar oferta" : "Close offer"}
          >
            ×
          </button>
          <div className="nac-thanks-card__top">
            {/* The existing brand mascot, not an AI-generated product photo. */}
            <Image src="/mascot.svg" alt="" width={56} height={56} aria-hidden="true" />
            <div className="nac-thanks-eyebrow">
              {es ? "UNA CAJA PARA COMPARTIR" : "A BOX MADE TO SHARE"}
            </div>
            <div className="nac-thanks-brand">NOT A CROISSANT™ · NYC</div>
            <h2 id="nac-thanks-title">NOT YOUR ORDINARY THANKSGIVING.</h2>
            <p className="nac-thanks-intro">
              {es
                ? "Esta vez, lleva algo diferente a la mesa."
                : "This year, bring something different to the table."}
            </p>
          </div>

          <div className="nac-thanks-offer">
            <div className="nac-thanks-offer__price">$35</div>
            <div className="nac-thanks-offer__caption">
              {es ? "La caja especial de 12" : "The special box of 12"}
            </div>
            <div className="nac-thanks-offer__divider" aria-hidden="true" />
            <div className="nac-thanks-offer__contents">
              <div><strong>6</strong><span>{es ? "clásicas" : "classics"}</span></div>
              <div className="nac-thanks-offer__plus" aria-hidden="true">+</div>
              <div><strong>6</strong><span>{es ? "rellenas" : "filled"}</span></div>
            </div>
          </div>

          <div className="nac-thanks-details">
            <div>
              <span className="nac-thanks-details__label">{es ? "DÍA DE ENTREGA" : "DELIVERY DAY"}</span>
              <strong>{es ? "26 de noviembre" : "November 26"}</strong>
            </div>
            <div>
              <span className="nac-thanks-details__label">{es ? "ENTREGA" : "DELIVERY"}</span>
              <strong>{es ? "Cargo aparte" : "Fee extra"}</strong>
            </div>
          </div>

          <p className="nac-thanks-footnote">
            {es
              ? "Entrega en Manhattan y Brooklyn sujeta a confirmación. En la tienda, elige 6 clásicas, 6 rellenas y la fecha del 26 de noviembre; el código se llevará automáticamente."
              : "Manhattan and Brooklyn delivery subject to confirmation. In the shop, choose 6 classics, 6 filled and November 26; the promo code carries over automatically."}
          </p>

          <Link
            className="nac-thanks-cta"
            href={"/app?lang=" + locale + "&promo=" + encodeURIComponent(offer.code)}
            onClick={() => setOpen(false)}
          >
            {es ? "RESERVAR MI CAJA" : "PRE-ORDER MY BOX"}
            <span aria-hidden="true"> ↗</span>
          </Link>
          <button className="nac-thanks-dismiss" type="button" onClick={() => setOpen(false)}>
            {es ? "Seguir mirando" : "Keep browsing"}
          </button>
        </div>
      </dialog>
    </>
  );
}

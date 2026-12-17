"use client";
import Image from "next/image";
import { canOptimize } from "@/lib/imageHost";

import { useCart } from "@/context/CartContext";
import { useI18n } from "@/context/I18nContext";
import { allowsHalfDozen, halfNeedsMix, lineTotalCents, minQtyOf, smallestStep, snapQty, stepDown } from "@/lib/catalog";
import { t } from "@/lib/i18n";
import { fmtCents, fmtQtyUnit } from "@/lib/format";

export default function QuickOrderProducts() {
  const { catalog, qty, setQty } = useCart();
  const { locale } = useI18n();
  const en = locale === "en";
  return <section className="quick-products">
    <p>{en ? "Choose your quantities. Your total stays visible below." : "Elige las cantidades. El total aparece siempre abajo."}</p>
    <div className="quick-product-list">
      {catalog.filter(p => p.active !== false).map(p => {
        const value = qty[p.id] || 0;
        const min = minQtyOf(p);
        const step = smallestStep(p);
        // Use the same sellable increments and minimum as the main shop. In
        // particular, 1 dozen must become 1½, and removing the minimum must
        // empty the line instead of having CartContext round it back up.
        const next = snapQty(p, value + step);
        const ceiling = Math.max(min, p.unit === "dozen" ? 6 : 36);
        const canAdd = next <= ceiling && (typeof p.stock !== "number" || next <= p.stock);
        const name = en ? p.nameEn || p.nameEs : p.nameEs;
        return <article key={p.id} className={`quick-product${value ? " is-selected" : ""}`}>
          <div className="quick-product-name">{p.imageUrl && <Image unoptimized={!canOptimize(p.imageUrl)} src={p.imageUrl} alt="" loading="lazy" width={60} height={60} />}<div><h3>{name}</h3><p>{fmtCents(p.priceCents)} / {p.unit === "dozen" ? (en ? "dozen" : "docena") : (en ? "each" : "unidad")}{min > step && ` · ${en ? "Min." : "Mín."} ${min}`}</p></div></div>
          <div className="quick-quantity" role="group" aria-label={name}>
            <button type="button" aria-label={`${en ? "Remove" : "Quitar"} ${name}`} disabled={!value} onClick={() => setQty(p.id, stepDown(p, value, step))}>−</button>
            <output aria-live="polite" aria-label={`${en ? "Quantity" : "Cantidad"} ${name}`}>{value ? fmtQtyUnit(p.unit, value, locale) : "0"}</output>
            <button type="button" aria-label={`${en ? "Add" : "Añadir"} ${name}`} disabled={!canAdd} onClick={() => setQty(p.id, next)}>+</button>
          </div>
          <div className="quick-product-foot">{p.stock === 0 ? (en ? "Sold out" : "Agotado") : value ? <><span>{p.unit === "dozen" ? `${value * 12} medialunas` : `${value} ${en ? "filled medialunas" : "medialunas rellenas"}`}</span><strong>{fmtCents(lineTotalCents(p, value))}</strong></> : p.unit === "dozen" ? allowsHalfDozen(p) ? (en ? "Sold by the half dozen or dozen" : "Por media docena o docena") : (en ? "Sold by the dozen" : "Por docena") : (en ? "Choose your quantity" : "Elige tu cantidad")}</div>
          {p.stock !== 0 && halfNeedsMix(p) && <p className="quick-product-foot">{t(locale, "shop.halfHint")}</p>}
        </article>;
      })}
    </div>
  </section>;
}


"use client";

import { useCart } from "@/context/CartContext";
import { useI18n } from "@/context/I18nContext";
import { allowsHalfDozen, lineTotalCents } from "@/lib/catalog";
import { fmtCents, fmtQtyUnit } from "@/lib/format";

export default function QuickOrderProducts() {
  const { catalog, qty, setQty } = useCart();
  const { locale } = useI18n();
  const en = locale === "en";
  return <section className="quick-products">
    <h2>{en ? "What would you like?" : "¿Qué te apetece?"}</h2>
    <p>{en ? "Tap + to add. You can change quantities anytime before paying." : "Pulsa + para añadir. Puedes ajustar las cantidades antes de pagar."}</p>
    <div className="quick-product-list">
      {catalog.filter(p => p.active !== false).map(p => {
        const value = qty[p.id] || 0;
        const min = Math.max(1, p.minQty || 1);
        const quantities = p.unit === "dozen"
          ? [0, ...(allowsHalfDozen(p) ? [0.5] : []), 1, 2, 3, 4, 5, 6]
          : [0, ...Array.from({ length: 37 - Math.min(min, 36) }, (_, i) => min + i)];
        if (value && !quantities.includes(value)) quantities.push(value);
        const options = quantities.sort((a, b) => a - b).filter(q => !q || typeof p.stock !== "number" || q <= p.stock || q === value);
        const index = options.indexOf(value);
        const name = en ? p.nameEn || p.nameEs : p.nameEs;
        return <article key={p.id} className={`quick-product${value ? " is-selected" : ""}`}>
          <div><h3>{name}</h3><p>{fmtCents(p.priceCents)} / {p.unit === "dozen" ? (en ? "dozen" : "docena") : (en ? "each" : "unidad")}{min > 1 && ` · ${en ? "Min." : "Mín."} ${min}`}</p></div>
          <div className="quick-quantity" role="group" aria-label={name}>
            <button type="button" aria-label={`${en ? "Remove" : "Quitar"} ${name}`} disabled={!value} onClick={() => setQty(p.id, options[Math.max(0, index - 1)] || 0)}>−</button>
            <output aria-live="polite" aria-label={`${en ? "Quantity" : "Cantidad"} ${name}`}>{value ? fmtQtyUnit(p.unit, value, locale) : "0"}</output>
            <button type="button" aria-label={`${en ? "Add" : "Añadir"} ${name}`} disabled={p.stock === 0 || index >= options.length - 1} onClick={() => setQty(p.id, options[index + 1])}>+</button>
          </div>
          <div className="quick-product-foot">{p.stock === 0 ? (en ? "Sold out" : "Agotado") : value ? <><span>{p.unit === "dozen" ? `${value * 12} medialunas` : `${value} ${en ? "filled medialunas" : "medialunas rellenas"}`}</span><strong>{fmtCents(lineTotalCents(p, value))}</strong></> : p.unit === "dozen" ? (en ? "Sold by the half dozen or dozen" : "Por media docena o docena") : (en ? "Choose your quantity" : "Elige tu cantidad")}</div>
        </article>;
      })}
    </div>
  </section>;
}

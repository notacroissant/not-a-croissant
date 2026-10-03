"use client";

import { useCart } from "@/context/CartContext";
import { useI18n } from "@/context/I18nContext";
import { allowsHalfDozen, lineTotalCents } from "@/lib/catalog";
import { fmtCents, fmtQtyUnit } from "@/lib/format";

export default function QuickOrderProducts() {
  const { catalog, qty, setQty } = useCart();
  const { locale } = useI18n();
  return <section className="card" style={{ padding: 18, marginBottom: 14 }}>
    <h2 style={{ margin: "0 0 6px", fontSize: 20 }}>{locale === "en" ? "Choose your medialunas" : "Elige tus medialunas"}</h2>
    <p style={{ margin: "0 0 16px", fontSize: 14 }}>{locale === "en" ? "Complete your details below. Pay with Zelle; no account needed." : "Completa tus datos abajo. Pago por Zelle, sin crear una cuenta."}</p>
    <div style={{ display: "grid", gap: 16 }}>
      {catalog.filter(p => p.active !== false).map(p => {
        const value = qty[p.id] || 0;
        const min = Math.max(1, p.minQty || 1);
        const quantities = p.unit === "dozen"
          ? [0, ...(allowsHalfDozen(p) ? [0.5] : []), 1, 2, 3, 4, 5, 6]
          : [0, ...Array.from({ length: 37 - Math.min(min, 36) }, (_, i) => min + i)];
        if (value && !quantities.includes(value)) quantities.push(value);
        const name = locale === "en" ? p.nameEn || p.nameEs : p.nameEs;
        return <label key={p.id} style={{ display: "grid", gap: 6, fontSize: 16 }}>
          <span style={{ fontWeight: 700 }}>{name}</span>
          <select className="field" aria-label={name} value={value} disabled={p.stock === 0}
            onChange={e => setQty(p.id, Number(e.target.value))}>
            {quantities.sort((a, b) => a - b).filter(q => !q || typeof p.stock !== "number" || q <= p.stock || q === value).map(q =>
              <option key={q} value={q}>{q ? `${fmtQtyUnit(p.unit, q, locale)} · ${fmtCents(lineTotalCents(p, q))}` : p.stock === 0 ? (locale === "en" ? "Sold out" : "Agotado") : (locale === "en" ? "Select quantity" : "Elige la cantidad")}</option>
            )}
          </select>
        </label>;
      })}
    </div>
  </section>;
}

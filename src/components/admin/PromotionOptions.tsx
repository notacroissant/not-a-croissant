"use client";

import type { CouponType, Product } from "@/lib/types";
import styles from "./CouponsTab.module.css";

type Values = {
  requireAccount: boolean; type: CouponType; freeShipping: boolean; firstPurchaseOnly: boolean; giftsFirstPurchaseOnly: boolean;
  customerLimit: string; maxDiscount: string; fulfillment: "any" | "pickup" | "delivery";
  discountProductIds: string[]; gifts: { productId: string; units: string }[];
};

export default function PromotionOptions({ form, catalog, busy, onChange }: {
  form: Values; catalog: Product[]; busy: boolean; onChange: (patch: Partial<Values>) => void;
}) {
  return <fieldset disabled={busy}>
    <legend><span>03</span>Combina beneficios y condiciones</legend>
    {form.type !== "shipping" && <label className={styles.activation}><input type="checkbox" checked={form.freeShipping} onChange={e => onChange({ freeShipping: e.target.checked })} /><span><strong>Añadir delivery gratis</strong><small>Se combina con el descuento y los regalos.</small></span></label>}
    <div className={styles.gifts}>
      <strong>Productos de regalo</strong><p className={styles.note}>Indica unidades individuales. Puedes regalar una clásica aunque se venda por docenas. Se añaden al pedido con importe $0 y cuentan en stock y producción.</p>
      {form.gifts.map((gift, index) => <div className={styles.giftRow} key={index}>
        <label>Producto de regalo {index + 1}<select className="field" required value={gift.productId} onChange={e => onChange({ gifts: form.gifts.map((g, i) => i === index ? { ...g, productId: e.target.value } : g) })}>
          <option value="">Elige un producto</option>{catalog.filter(p => p.id === gift.productId || !form.gifts.some(g => g.productId === p.id)).map(p => <option key={p.id} value={p.id} disabled={!p.active}>{p.nameEs}{!p.active ? " · No disponible" : ""}</option>)}
        </select></label>
        <label>Unidades de regalo {index + 1}<input className="field" type="number" required min="1" max="120" step="1" value={gift.units} onChange={e => onChange({ gifts: form.gifts.map((g, i) => i === index ? { ...g, units: e.target.value } : g) })} /></label>
        <button type="button" className="btn" aria-label={`Quitar regalo ${index + 1}`} onClick={() => onChange({ gifts: form.gifts.filter((_, i) => i !== index) })}>Quitar</button>
      </div>)}
      <button type="button" className="btn" disabled={form.gifts.length >= 10 || !catalog.some(p => p.active && !form.gifts.some(g => g.productId === p.id))} onClick={() => onChange({ gifts: [...form.gifts, { productId: catalog.find(p => p.active && !form.gifts.some(g => g.productId === p.id))?.id || "", units: "1" }] })}>Añadir producto de regalo</button>
      {form.gifts.length > 0 && <label className={styles.activation}><input type="checkbox" checked={form.giftsFirstPurchaseOnly} onChange={e => onChange({ giftsFirstPurchaseOnly: e.target.checked, ...(e.target.checked ? { firstPurchaseOnly: false } : {}) })} /><span><strong>Regalo solo en la primera compra</strong><small>{form.type === "fixed" || form.type === "percent" ? "El mismo código mantiene el descuento en los siguientes pedidos. " : "Los otros beneficios, si los hay, se pueden repetir. "}El regalo se reserva una vez y se consume al confirmar el primer pago. Sin marcar: los regalos se repiten en cada pedido.</small></span></label>}
    </div>
    <label>¿Requiere cuenta?<select className="field" value={form.requireAccount ? "required" : "guest"} onChange={e => onChange({ requireAccount: e.target.value === "required" })}>
      <option value="guest">No, permitir invitados</option><option value="required">Sí, cuenta obligatoria</option>
    </select><small>{form.requireAccount ? "El cliente debe iniciar sesión o registrarse y verificar su correo. Un código de invitado no permite usar esta promoción." : "No es necesario crear una cuenta. Si la promoción tiene límites por cliente o beneficios de primera compra, el invitado verifica su correo con un código."}</small></label>
    <div className={styles.fieldGrid}>
      <label>Aplicar a<select className="field" value={form.fulfillment} onChange={e => onChange({ fulfillment: e.target.value as Values["fulfillment"] })}><option value="any">Pickup y delivery</option><option value="pickup">Solo pickup</option><option value="delivery">Solo delivery</option></select></label>
      <label>Cuántas veces puede usar el código cada cliente<input className="field" type="number" min="0" max="1000" step="1" value={form.customerLimit} onChange={e => onChange({ customerLimit: e.target.value })} placeholder="0 = sin límite" /><small>0 = sin límite. Cuenta los pedidos pagados; los pendientes reservan un uso. Este límite afecta a toda la promoción.</small></label>
      {(form.type === "fixed" || form.type === "percent") && <label>Descuento máximo sobre productos (USD)<input className="field" type="number" min="0" step="0.01" value={form.maxDiscount} onChange={e => onChange({ maxDiscount: e.target.value })} placeholder="0 = sin tope" /></label>}
    </div>
    <label className={styles.activation}><input type="checkbox" checked={form.firstPurchaseOnly} onChange={e => onChange({ firstPurchaseOnly: e.target.checked, ...(e.target.checked ? { giftsFirstPurchaseOnly: false } : {}) })} /><span><strong>Toda la promoción solo en la primera compra</strong><small>Después del primer pago dejan de aplicar tanto el descuento como los regalos. Déjalo desmarcado para mantener el descuento.</small></span></label>
    {(form.firstPurchaseOnly || form.giftsFirstPurchaseOnly || Number(form.customerLimit) > 0) && <p className={styles.note}>El cliente verifica su correo para reconocer su primera compra y controlar los usos. {form.requireAccount ? "Esta promoción exige una cuenta con correo verificado." : "Puede hacerlo como invitado con un código por email, sin crear una cuenta."} Un pedido pendiente reserva el regalo; cancelarlo sin pago vuelve a dejarlo disponible.</p>}
    {(form.type === "fixed" || form.type === "percent") && <details><summary>Productos que reciben el descuento · {form.discountProductIds.length ? form.discountProductIds.length + " seleccionados" : "Todos"}</summary><p className={styles.note}>Deja la selección vacía para descontar todos los productos comprados. Los regalos y el delivery no cuentan para la compra mínima.</p><div className={styles.productChoices}>{catalog.map(p => <label key={p.id}><input type="checkbox" checked={form.discountProductIds.includes(p.id)} onChange={e => onChange({ discountProductIds: e.target.checked ? [...form.discountProductIds, p.id] : form.discountProductIds.filter(id => id !== p.id) })} />{p.nameEs}{!p.active ? " · No disponible" : ""}</label>)}</div></details>}
  </fieldset>;
}

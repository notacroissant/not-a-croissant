"use client";
import { useRouter } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { useI18n } from "@/context/I18nContext";
import { useStoreConfig } from "@/components/useStoreConfig";
import { MAX_QTY, minQtyOf, priceLabel, productName } from "@/lib/catalog";
import { HalfHint, BakingGuide } from "@/components/ProductNotes";
import { fmtQtyUnit } from "@/lib/format";
import { selectedProductId } from "@/lib/productSelection";
import "./FocusedProduct.css";

/** Keep the variety chosen on a public product page visible at the store entrance.
 * Adding is always an explicit click, using the same live catalog rules as Shop.
 * Reloading, signing in or following a promotion must never add items silently.
 */
export default function FocusedProduct({ productId }: { productId: string | null }) {
  const { catalog, qty, setQty } = useCart();
  const { locale } = useI18n();
  const store = useStoreConfig();
  const router = useRouter();
  const id = selectedProductId(productId);
  const product = id ? catalog.find(p => p.id === id && p.active !== false) : undefined;
  if (!product) return null;
  const es = locale === "es", name = productName(product, locale), minimum = minQtyOf(product);
  const inCart = (qty[product.id] || 0) > 0;
  const limit = Math.min(MAX_QTY, typeof product.stock === "number" ? product.stock : MAX_QTY);
  const unavailable = minimum > limit;
  const disabled = unavailable || store.loading || store.error || !store.preordersOpen;
  function dismiss() {
    const url = new URL(window.location.href);
    url.searchParams.delete("product");
    router.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false });
  }
  function review() {
    const target = document.getElementById("shop-summary");
    target?.scrollIntoView({ block: "start", behavior: "auto" });
    target?.focus({ preventScroll: true });
  }
  return <section className="focused-product" aria-labelledby="focused-product-title">
    <div className="focused-product-copy">
      <p className="focused-product-eyebrow">{es ? "LA QUE TE GUSTÓ" : "THE ONE YOU CAME FOR"}</p>
      <h2 id="focused-product-title">{name}</h2>
      <p>{priceLabel(product, locale)}</p>
      {!unavailable && <HalfHint product={product} locale={locale} />}
      {product.id === "cz" && <BakingGuide locale={locale} />}
      {inCart && <p role="status">{es ? "Ya está en tu pedido. Ajusta la cantidad en la tienda." : "Already in your order. Adjust the quantity in the store."}</p>}
      {unavailable && <p role="status">{es ? "Este formato no está disponible ahora. Puedes elegir otra variedad." : "This pack is unavailable right now. You can choose another variety."}</p>}
    </div>
    <div className="focused-product-actions">
      {inCart ? <button type="button" className="btn btn-primary" onClick={review}>{es ? "Ver mi pedido" : "Review my order"}</button>
        : <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => { if (!disabled) setQty(product.id, minimum); }}>
          {es ? "Añadir" : "Add"} {fmtQtyUnit(product.unit, minimum, locale)}
        </button>}
      <button type="button" className="focused-product-dismiss" onClick={dismiss}>{es ? "Ver toda la tienda" : "Browse everything"}</button>
    </div>
  </section>;
}

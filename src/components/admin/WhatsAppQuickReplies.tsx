"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Icon from "@/components/ui/Icon";
import type { WhatsappCustomerOrder } from "@/lib/whatsappCustomer";
import { filterQuickReplies, quickReplyDraft, REPLY_CATEGORIES, whatsappQuickReplies, type ReplyCategory, type ReplyLocale, type ReplyProduct } from "@/lib/whatsappQuickReplies";
import styles from "./whatsappInbox.module.css";

export default function WhatsAppQuickReplies({ name, order, locale, onLocale, draft, disabledReason, onInsert }: {
  name: string; order?: WhatsappCustomerOrder; locale: ReplyLocale; onLocale: (locale: ReplyLocale) => void;
  draft: string; disabledReason: string; onInsert: (body: string) => void;
}) {
  const [search, setSearch] = useState(""), [category, setCategory] = useState<ReplyCategory>("suggested");
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = root.current?.closest<HTMLElement>("[data-whatsapp-panel-scroll]");
    if (scroller) scroller.scrollTop = 0;
  }, [search, category, locale]);
  const [products, setProducts] = useState<ReplyProduct[] | null>(null), [catalogError, setCatalogError] = useState(false), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); let active = true;
    const timeout = setTimeout(() => controller.abort(), 12000);
    setProducts(null); setCatalogError(false);
    void (async () => {
      try {
        const response = await fetch("/api/catalog", { method: "GET", cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.productos)) throw new Error("Catalog unavailable");
        const rows: ReplyProduct[] = data.productos.filter((p: ReplyProduct | null) => p && typeof p.nameEs === "string" && typeof p.nameEn === "string" && (p.unit === "unit" || p.unit === "dozen") && Number.isFinite(p.priceCents) && p.priceCents > 0);
        if (rows.length !== data.productos.length) throw new Error("Invalid catalog");
        if (active) setProducts(rows);
      } catch { if (active) setCatalogError(true); }
      finally { clearTimeout(timeout); }
    })();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [attempt]);
  const replies = whatsappQuickReplies({ name, order, locale, products });
  const shown = filterQuickReplies(replies, category, search, order);
  const showsPrices = shown.some(r => r.id === "prices");
  return <div ref={root} className={styles.quickReplies}>
    <div className={styles.quickControls}>
      <div className={styles.quickLanguageRow}>
        <span>Idioma del mensaje</span>
        <div className={styles.quickLanguages} role="group" aria-label="Idioma de respuestas rápidas">
          <button type="button" aria-pressed={locale === "es"} onClick={() => onLocale("es")}>Español</button>
          <button type="button" aria-pressed={locale === "en"} onClick={() => onLocale("en")}>English</button>
        </div>
      </div>
      <div className={styles.quickSearch}><Icon name="search" size={18} />
        <input type="search" aria-label="Buscar respuestas rápidas" placeholder="Busca: precio, fecha, Zelle…" value={search} onChange={e => setSearch(e.target.value)} />
        {search && <button type="button" aria-label="Limpiar búsqueda" onClick={() => setSearch("")}><Icon name="x" size={18} /></button>}
      </div>
      <div className={styles.quickCategories} role="group" aria-label="Categorías de respuestas">
        {REPLY_CATEGORIES.map(c => <button type="button" key={c.id} aria-pressed={!search && category === c.id} onClick={() => { setCategory(c.id); setSearch(""); }}>{c.label}</button>)}
      </div>
    </div>
    <div className={styles.quickContext}><Icon name={order ? "box" : "medialuna"} size={22} /><div><strong>{order ? `Con los datos de ${order.orderNum}` : "Con el tono de NOT"}</strong><span>Se añade al borrador para que lo revises.</span></div></div>
    {disabledReason && <p className={styles.panelError} role="status">{disabledReason}</p>}
    {showsPrices && catalogError && <div className={styles.quickCatalogError} role="status"><span>No pudimos cargar los precios. Puedes usar «Enlace para pedir».</span><button type="button" onClick={() => setAttempt(n => n + 1)}>Reintentar catálogo</button></div>}
    <p className={styles.quickCount} role="status">{shown.length} {shown.length === 1 ? "respuesta" : "respuestas"}{search ? " · búsqueda en todas las categorías" : ""}</p>
    <div className={styles.quickList}>
      {shown.map(reply => {
        const fits = quickReplyDraft(draft, reply.body).fits;
        const reason = disabledReason || (reply.id === "prices" && !products ? catalogError ? "Precios no disponibles. Reintenta la consulta." : "Cargando los precios de la tienda…" : reply.unavailable) || (!fits ? "No cabe en el borrador. Acorta el texto antes de añadirla." : "");
        return <button key={reply.id} type="button" aria-label={reply.label} disabled={!!reason} onClick={() => onInsert(reply.body)} className={styles.quickReply}>
          <span className={styles.quickReplyHeading}><strong>{reply.label}</strong><Icon name="plus" size={18} /></span>
          {reply.body && <span className={styles.quickReplyPreview}>{reply.body}</span>}
          <span className={styles.quickReplyFoot}>{reason || `${reply.body.length} caracteres · Añadir al borrador`}</span>
        </button>;
      })}
    </div>
    {!shown.length && <div className={styles.quickEmpty}><Icon name="search" size={24} /><strong>No encontramos esa respuesta</strong><p>Prueba con «pago», «delivery» o «pedido».</p><button type="button" onClick={() => { setSearch(""); setCategory("all"); }}>Ver todas las respuestas</button></div>}
  </div>;
}

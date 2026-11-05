"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import PromotionMetrics from "./PromotionMetrics";
import PromotionOptions from "./PromotionOptions";
import Icon, { type IconName } from "@/components/ui/Icon";
import type { Coupon, CouponType, Product } from "@/lib/types";
import { CATALOG } from "@/lib/catalog";
import type { PromotionReport } from "@/lib/promotionMetrics";
import { couponDate, couponDateBoundary, couponStatus, discountFor, normalizeCode } from "@/lib/coupon";
import { promotionUrl } from "@/lib/promotionLink";
import { fmtCents } from "@/lib/money";
import styles from "./CouponsTab.module.css";

export interface CouponActions {
  list: () => Promise<Coupon[]>;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
  remove: (code: string) => Promise<boolean>;
  metrics?: boolean;
}
const empty = { code: "", type: "fixed" as CouponType, value: "", min: "", limit: "", start: "", end: "", partner: "", active: false,
  requireAccount: false, freeShipping: false, firstPurchaseOnly: false, giftsFirstPurchaseOnly: false, customerLimit: "", maxDiscount: "", fulfillment: "any" as "any" | "pickup" | "delivery", bundlePrice: "", bundleDate: "", bundleClassic: "cf", bundleFilled: ["dl", "jq"] as string[], discountProductIds: [] as string[], gifts: [] as { productId: string; units: string }[] };
const states = ["Todos", "Activo", "Programado", "Pausado", "Agotado", "Vencido"];
const deal = (c: Pick<Coupon, "type" | "value" | "freeShipping" | "gifts" | "bundle">) => c.bundle ? `Combo 6 + 6 por ${fmtCents(c.bundle.priceCents)} · ${c.bundle.deliveryDate} · delivery aparte` : [c.type === "shipping" ? "Delivery gratis" : c.type === "none" ? "" : c.type === "percent" ? `${c.value}% de descuento` : `${fmtCents(c.value)} de descuento`, c.freeShipping && c.type !== "shipping" ? "delivery gratis" : "", c.gifts?.length ? `${c.gifts.reduce((n, g) => n + g.units, 0)} u de regalo` : ""].filter(Boolean).join(" + ") || "Elige un beneficio";
const cents = (value: string) => Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value) * 100)) : 0;
const templates: { label: string; hint: string; icon: IconName; patch: Partial<typeof empty> }[] = [
  { label: "Thanksgiving 2026", hint: "6 clásicas + 6 rellenas · $35 · 26 nov", icon: "medialuna", patch: { code: "THANKSNOT35", type: "fixed", value: "1", partner: "Thanksgiving 2026", start: "2026-11-05", end: "2026-11-24", fulfillment: "delivery", bundlePrice: "35", bundleDate: "2026-11-26", bundleClassic: "cf", bundleFilled: ["dl", "jq"] } },
  { label: "Instagram", hint: "10% · mínimo $30 · 50 usos", icon: "mobile", patch: { type: "percent", value: "10", min: "30", limit: "50", partner: "Instagram" } },
  { label: "Colaboración", hint: "15% · mínimo $30 · 50 usos", icon: "gift", patch: { type: "percent", value: "15", min: "30", limit: "50", partner: "Colaboración" } },
  { label: "Delivery gratis", hint: "Mínimo $50 · 25 usos", icon: "truck", patch: { type: "shipping", value: "", min: "50", limit: "25", partner: "Delivery" } },
  { label: "Primera compra", hint: "$5 en cada pedido · 1 clásica solo en el primero", icon: "medialuna", patch: { type: "fixed", value: "5", firstPurchaseOnly: false, giftsFirstPurchaseOnly: true, customerLimit: "0", gifts: [{ productId: "cf", units: "1" }], partner: "Primera compra" } },
];

export default function CouponsTab({ actions, announcement, catalog = CATALOG }: { actions: CouponActions; announcement?: ReactNode; catalog?: Product[] }) {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("Todos");
  const [campaign, setCampaign] = useState("");
  const [sort, setSort] = useState("recent");
  const [view, setView] = useState("codes");
  const [limit, setLimit] = useState(24);
  const [report, setReport] = useState<PromotionReport | null>(null);
  const [example, setExample] = useState("30");
  const [delivery, setDelivery] = useState("10");
  const [eligibleExample, setEligibleExample] = useState("30");
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const campaignInput = useRef<HTMLInputElement>(null);
  const actionsRef = useRef(actions);
  const mounted = useRef(false);
  useEffect(() => { actionsRef.current = actions; }, [actions]);
  const reload = useCallback(async () => {
    setLoading(true);
    try { const data = await actionsRef.current.list(); if (mounted.current) setCoupons(data); }
    catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "No se pudieron cargar los cupones."); }
    finally { if (mounted.current) setLoading(false); }
  }, []);
  useEffect(() => { mounted.current = true; void reload(); return () => { mounted.current = false; }; }, [reload]);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open) {
      if (!el.open) { if (typeof el.showModal === "function") el.showModal(); else el.setAttribute("open", ""); }
      (editing ? campaignInput : codeInput).current?.focus();
    } else if (el.open) {
      if (typeof el.close === "function") el.close(); else el.removeAttribute("open");
      opener.current?.focus();
    }
  }, [open, editing]);
  function change<K extends keyof typeof empty>(key: K, value: typeof empty[K]) { setForm(f => ({ ...f, [key]: value })); }
  function edit(c?: Coupon, duplicate = false, template?: Partial<typeof empty>) {
    opener.current = document.activeElement as HTMLElement;
    setError(""); setNotice(""); setEditing(c && !duplicate ? c.code : null);
    setForm(c ? { code: duplicate ? "" : c.code, type: c.type, value: String(c.type === "fixed" ? c.value / 100 : c.value), min: String(c.minCents / 100), limit: String(c.usageLimit), start: couponDate(c.startsAt), end: couponDate(c.expiresAt), partner: c.partner || "", active: duplicate ? false : c.active,
      requireAccount: c.requireAccount === true, freeShipping: !!c.freeShipping, firstPurchaseOnly: !!c.firstPurchaseOnly, giftsFirstPurchaseOnly: !!c.giftsFirstPurchaseOnly, customerLimit: String(c.perCustomerLimit || ""), maxDiscount: c.maxDiscountCents ? String(c.maxDiscountCents / 100) : "", fulfillment: c.fulfillment || "any", discountProductIds: [...(c.discountProductIds ?? [])], gifts: (c.gifts ?? []).map(g => ({ productId: g.productId, units: String(g.units) })), bundlePrice: c.bundle ? String(c.bundle.priceCents / 100) : "", bundleDate: c.bundle?.deliveryDate || "", bundleClassic: c.bundle?.classicProductId || "cf", bundleFilled: c.bundle?.filledProductIds || ["dl", "jq"] } : { ...empty, ...template });
    setExample(c?.bundle || template?.bundlePrice ? "43.50" : "30"); setEligibleExample("30"); setDelivery("10"); setOpen(true);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const ok = await actionsRef.current.save({ code: normalizeCode(form.code), type: form.type,
        value: form.type === "shipping" || form.type === "none" ? 0 : Math.round(Number(form.value) * (form.type === "fixed" ? 100 : 1)),
        minCents: Math.round(Number(form.min) * 100), usageLimit: Number(form.limit),
        startsAt: couponDateBoundary(form.start), expiresAt: couponDateBoundary(form.end, true),
        partner: form.partner, active: form.active, createOnly: !editing, editOnly: !!editing,
        requireAccount: form.requireAccount, freeShipping: form.freeShipping, firstPurchaseOnly: form.firstPurchaseOnly, giftsFirstPurchaseOnly: form.giftsFirstPurchaseOnly && form.gifts.length > 0, perCustomerLimit: Number(form.customerLimit), maxDiscountCents: cents(form.maxDiscount), fulfillment: form.fulfillment,
        bundle: form.bundlePrice ? { priceCents: cents(form.bundlePrice), deliveryDate: form.bundleDate, classicProductId: form.bundleClassic, filledProductIds: form.bundleFilled } : null,
        discountProductIds: form.discountProductIds, gifts: form.gifts.map(g => ({ productId: g.productId, units: Number(g.units) })),
      });
      if (!ok) throw new Error("No se pudo guardar el cupón.");
      setOpen(false); setNotice(form.active ? "Cupón guardado. Disponible según sus fechas y usos restantes." : "Cupón guardado en pausa. Puedes activarlo cuando esté listo.");
      await reload();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); }
    finally { setBusy(false); }
  }
  async function toggle(c: Coupon) {
    setBusy(true); setError(""); setNotice("");
    try {
      if (!await actionsRef.current.save({ ...c, active: !c.active, editOnly: true })) throw new Error("No se pudo cambiar el estado.");
      await reload(); setNotice(c.active ? `${c.code} está pausado.` : `${c.code} está habilitado según su vigencia y usos.`);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo cambiar el estado."); }
    finally { setBusy(false); }
  }
  async function remove(c: Coupon) {
    if (!confirm(`¿Borrar ${c.code}? Solo se pueden borrar cupones que nunca se hayan utilizado ni tengan pedidos asociados.`)) return;
    setBusy(true); setError("");
    try { if (!await actionsRef.current.remove(c.code)) throw new Error("No se pudo borrar."); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo borrar."); }
    finally { setBusy(false); }
  }
  async function copy(c: Coupon, text: boolean | "link" = false) {
    setError(""); setNotice("");
    const link = promotionUrl(c.code);
    const benefit = c.bundle ? `6 classics + 6 eligible filled medialunas for ${fmtCents(c.bundle.priceCents)}. Delivery on ${c.bundle.deliveryDate} only; delivery fee extra` : [c.type === "shipping" ? "free delivery" : c.type === "none" ? "" : c.type === "percent" ? `${c.value}% off` : `${fmtCents(c.value)} off`, c.freeShipping && c.type !== "shipping" ? "free delivery" : "", ...(c.gifts ?? []).map(g => `${g.units} ${(catalog.find(p => p.id === g.productId)?.nameEn || g.productId).toLowerCase()} free`)].filter(Boolean).join(" + ");
    const message = `A little NOT for your day. Use ${c.code} for ${benefit}.${c.minCents ? ` Minimum items subtotal: ${fmtCents(c.minCents)}.` : ""}${c.giftsFirstPurchaseOnly ? " Gifts on first purchase only; the same code keeps the discount on later orders." : ""}${c.firstPurchaseOnly ? " First purchase only." : c.perCustomerLimit ? ` Up to ${c.perCustomerLimit} paid uses per customer.` : ""}${c.fulfillment && c.fulfillment !== "any" ? ` ${c.fulfillment === "pickup" ? "Pickup" : "Delivery"} orders only.` : ""}${c.discountProductIds?.length ? ` Discount on ${c.discountProductIds.map(id => catalog.find(p => p.id === id)?.nameEn || id).join(", ")}.` : ""}${c.maxDiscountCents ? ` Product discount capped at ${fmtCents(c.maxDiscountCents)}.` : ""}${c.startsAt ? ` Starts ${couponDate(c.startsAt)}.` : ""}${c.expiresAt ? ` Valid through ${couponDate(c.expiresAt)} (New York time).` : ""} One code per order. Subject to availability. Open your promotion: ${link}`;
    try {
      await navigator.clipboard.writeText(text === "link" ? link : text ? message : c.code);
      setNotice(text === "link" ? `Enlace de ${c.code} copiado. Abre la tienda con la promoción preparada.` : text ? `Texto de ${c.code} copiado. Listo para compartir.` : `${c.code} copiado.`);
    } catch { setError(`No se pudo copiar. ${text ? `Enlace: ${link}` : `Código: ${c.code}`}`); }
  }
  const metrics = new Map(report?.codes.map(c => [c.code, c]));
  const campaigns = [...new Set(coupons.map(c => c.partner).filter((s): s is string => !!s))].sort();
  const visible = coupons.filter(c => `${c.code} ${c.partner || ""}`.toLowerCase().includes(search.toLowerCase()) && (filter === "Todos" || couponStatus(c) === filter) && (!campaign || c.partner === campaign))
    .sort((a, b) => sort === "revenue" ? (metrics.get(b.code)?.netCents ?? 0) - (metrics.get(a.code)?.netCents ?? 0) || b.createdAt - a.createdAt : sort === "uses" ? b.usedCount - a.usedCount : sort === "name" ? a.code.localeCompare(b.code) : b.createdAt - a.createdAt);
  const draftCoupon: Coupon = { code: form.code, type: form.type, value: form.type === "fixed" ? cents(form.value) : Number(form.value) || 0, minCents: cents(form.min), usedCount: 0, usageLimit: Number(form.limit) || 0, active: true, expiresAt: null, createdAt: 0,
    ...(form.bundlePrice ? { bundle: { priceCents: cents(form.bundlePrice), deliveryDate: form.bundleDate, classicProductId: form.bundleClassic, filledProductIds: form.bundleFilled } } : {}),
    freeShipping: form.freeShipping, maxDiscountCents: cents(form.maxDiscount), gifts: form.gifts.map(g => ({ productId: g.productId, units: Number(g.units) || 0 })) };
  const eligible = cents(example) >= Math.max(draftCoupon.minCents, draftCoupon.bundle?.priceCents ?? 0);
  const sampleDelivery = form.type === "shipping" || form.freeShipping ? cents(delivery) : 0;
  const saving = eligible ? draftCoupon.bundle ? Math.max(0, cents(example) - draftCoupon.bundle.priceCents) : discountFor(draftCoupon, form.discountProductIds.length ? Math.min(cents(example), cents(eligibleExample)) : cents(example), sampleDelivery) : 0;
  const overview = [
    { label: "Códigos activos", value: loading ? "—" : coupons.filter(c => couponStatus(c) === "Activo").length, detail: "Disponibles ahora", icon: "tag" as IconName },
    ...(actions.metrics ? [
      { label: "Neto cobrado", value: report ? fmtCents(report.totals.netCents) : "—", detail: "Cobros menos reembolsos", icon: "card" as IconName },
      { label: "Pedidos con cobro", value: report?.totals.paidOrders ?? "—", detail: report ? `${report.totals.pendingOrders} pendientes de pago` : "Período del informe", icon: "bag" as IconName },
      { label: "Descuentos registrados", value: report ? fmtCents(report.totals.discountCents) : "—", detail: "En pedidos con cobro", icon: "gift" as IconName },
    ] : [{ label: "Usos y reservas", value: loading ? "—" : coupons.reduce((n, c) => n + c.usedCount, 0), detail: "Disponibilidad de los códigos", icon: "bag" as IconName }]),
  ];
  return <section className={styles.hub} aria-label="Códigos de promoción">
    <header className={styles.hero}>
      <div><span className={styles.eyebrow}>NOT / PROMOCIONES</span><h2>Un buen código.<br />Más medialunas.</h2><p>Crea tus campañas, comparte el código o su enlace y sigue sus resultados.</p></div>
      <div className={styles.heroAction}><Icon name="medialuna" size={72} /><button className={styles.lightButton} disabled={busy || loading} onClick={() => edit()}><Icon name="plus" size={16} />Nuevo cupón</button></div>
    </header>
    <div className={styles.overview}>{overview.map(s => <div className={styles.stat} key={s.label}><div><span>{s.label}</span><Icon name={s.icon} size={17} /></div><strong>{s.value}</strong><small>{s.detail}</small></div>)}</div>
    {actions.metrics && <p className={styles.period}>{report ? `Resultados del ${report.from} al ${report.to}, según la fecha de creación del pedido. Cambia el período en Resultados.` : "Consulta Resultados para elegir el período y cargar el informe. Un guion indica que el informe no está disponible."}</p>}
    <nav className={styles.tabs} aria-label="Promociones">
      <button aria-pressed={view === "codes"} onClick={() => setView("codes")}><Icon name="tag" size={16} />Códigos</button>
      {actions.metrics && <button aria-pressed={view === "results"} onClick={() => setView("results")}><Icon name="card" size={16} />Resultados</button>}
      {announcement && <button aria-pressed={view === "email"} onClick={() => setView("email")}><Icon name="mail" size={16} />Email</button>}
    </nav>
    {error && !open && <div className={styles.alert} role="alert">{error} <button className="btn" disabled={loading} onClick={() => { setError(""); void reload(); }}>Actualizar códigos</button></div>}
    {notice && <div className={styles.notice} role="status"><Icon name="check" size={16} />{notice}</div>}
    <div hidden={view !== "codes"}>
      <div className={styles.sectionHeading}><div><h3>Tus códigos</h3><p>Cada promoción tiene su enlace. Cópialo para compartir sin escribir el código.</p></div><button className="btn" disabled={loading || busy} onClick={() => { setError(""); void reload(); }}><Icon name="repeat" size={15} />Actualizar</button></div>
      <div className={styles.filters}>
        <label className={styles.search}>Buscar código o campaña<div><Icon name="search" size={17} /><input className="field" type="search" value={search} onChange={e => { setSearch(e.target.value); setLimit(24); }} placeholder="Instagram, evento, NOT10…" /></div></label>
        <label>Estado<select className="field" value={filter} onChange={e => { setFilter(e.target.value); setLimit(24); }}>{states.map(s => <option key={s}>{s}</option>)}</select></label>
        <label>Campaña<select className="field" value={campaign} onChange={e => { setCampaign(e.target.value); setLimit(24); }}><option value="">Todas las campañas</option>{campaigns.map(s => <option key={s}>{s}</option>)}</select></label>
        <label>Ordenar<select className="field" value={sort} onChange={e => setSort(e.target.value)}><option value="recent">Más recientes</option>{actions.metrics && <option value="revenue">Más ingresos</option>}<option value="uses">Más usos y reservas</option><option value="name">Código A–Z</option></select></label>
      </div>
      {loading ? <div className={styles.empty} role="status">Cargando códigos…</div> : visible.length ? <>
        <p className={styles.resultCount}>{visible.length} {visible.length === 1 ? "código" : "códigos"}{visible.length !== coupons.length ? ` de ${coupons.length}` : ""}</p>
        <div className={styles.codes}>{visible.slice(0, limit).map(c => { const status = couponStatus(c), m = metrics.get(c.code); return <article className={styles.coupon} key={c.code}>
          <div className={styles.couponTop}><span className={styles.campaign}>{c.partner || "Sin campaña"}</span><span className={`${styles.badge} ${status === "Activo" ? styles.active : status === "Programado" ? styles.scheduled : styles.muted}`}>{status}</span></div>
          <h4>{c.code}</h4><p className={styles.deal}>{deal(c)}</p>
          <div className={styles.conditions}>{c.firstPurchaseOnly && <span>Toda la promoción: solo primera compra</span>}{c.giftsFirstPurchaseOnly && <span>Descuento repetible · regalo solo en la primera compra</span>}{!c.firstPurchaseOnly && !!c.perCustomerLimit && <span>Hasta {c.perCustomerLimit} usos por cliente</span>}{c.fulfillment && c.fulfillment !== "any" && <span>Solo {c.fulfillment}</span>}{!!c.maxDiscountCents && <span>Descuento de productos hasta {fmtCents(c.maxDiscountCents)}</span>}{c.gifts?.map(g => <span key={g.productId}>{g.units} u de {catalog.find(p => p.id === g.productId)?.nameEs || g.productId} de regalo</span>)}</div>
          <div className={styles.conditions}><span><Icon name="bag" size={14} />{c.minCents ? `Mínimo ${fmtCents(c.minCents)}` : "Sin compra mínima"}</span><span><Icon name="calendar" size={14} />{c.startsAt ? `Desde ${couponDate(c.startsAt)}` : "Sin fecha de inicio"}{c.expiresAt ? ` · Hasta ${couponDate(c.expiresAt)}` : " · Sin vencimiento"}</span></div>
          <div className={styles.usage}><span>{c.usedCount}{c.usageLimit ? ` de ${c.usageLimit}` : ""} usos/reservas</span><strong>{c.usageLimit ? `${Math.max(0, c.usageLimit - c.usedCount)} restantes` : "Sin límite total"}</strong></div>
          {c.usageLimit > 0 && <progress max={c.usageLimit} value={Math.min(c.usedCount, c.usageLimit)} aria-label={`Disponibilidad de ${c.code}`} />}
          {actions.metrics && <div className={styles.cardMetrics}><div><span>Neto cobrado</span><strong>{report ? fmtCents(m?.netCents ?? 0) : "—"}</strong></div><div><span>Con cobro</span><strong>{report ? m?.paidOrders ?? 0 : "—"}</strong></div><div><span>Pendientes</span><strong>{report ? m?.pendingOrders ?? 0 : "—"}</strong></div></div>}
          <div className={styles.cardActions}><button className="btn" onClick={() => void copy(c, "link")} aria-label={`Copiar enlace de ${c.code}`}>Copiar enlace</button><button className="btn" onClick={() => void copy(c)}>Copiar código</button><button className="btn" disabled={busy} onClick={() => edit(c)}>Editar</button><button className={styles.textButton} disabled={busy} onClick={() => void toggle(c)}>{c.active ? "Pausar" : "Habilitar"}</button><details className={styles.more}><summary aria-label={`Más acciones para ${c.code}`}><Icon name="dots" size={18} /></summary><div><button onClick={() => void copy(c, true)}>Copiar texto para compartir</button><button disabled={busy} onClick={() => edit(c, true)}>Duplicar</button>{c.usedCount === 0 && <button disabled={busy} onClick={() => void remove(c)}>Borrar</button>}</div></details></div>
        </article>; })}</div>
        {visible.length > limit && <button className="btn" onClick={() => setLimit(n => n + 24)}>Ver más códigos ({limit} de {visible.length})</button>}
        <p className={styles.note}>Usos y reservas indican disponibilidad; los ingresos solo incluyen cobros confirmados. El neto incluye delivery y cargos de tarjeta, sin propinas, y no representa beneficio. Un cupón por pedido. Compartir el enlace no activa una promoción pausada ni cambia sus requisitos.</p>
      </> : <div className={styles.empty}><Icon name="tag" size={34} /><h4>{coupons.length ? "Sin coincidencias" : "Tu próxima campaña empieza aquí"}</h4><p>{coupons.length ? "Prueba otra búsqueda o cambia los filtros." : "Prepara tu primer código y activa la promoción cuando esté lista."}</p>{coupons.length ? <button className="btn" onClick={() => { setSearch(""); setFilter("Todos"); setCampaign(""); }}>Limpiar filtros</button> : <button className="btn btn-terracotta" onClick={() => edit()}>Crear mi primer código</button>}</div>}
      <aside className={styles.starters}><div className={styles.sectionHeading}><div><span className={styles.eyebrow}>UN PUNTO DE PARTIDA</span><h3>Prepara tu próxima campaña</h3><p>Plantillas editables. Se guardan en pausa hasta que decidas activarlas.</p></div></div><div>{templates.map(t => <button key={t.label} disabled={busy || loading} onClick={() => edit(undefined, false, t.patch)}><Icon name={t.icon} size={22} /><span><strong>{t.label}</strong><small>{t.hint}</small></span><Icon name="arrowRight" size={18} /></button>)}</div></aside>
    </div>
    {actions.metrics && <div hidden={view !== "results"}><PromotionMetrics coupons={coupons} onReport={setReport} /></div>}
    {announcement && <div hidden={view !== "email"} className={styles.email}><div><span className={styles.eyebrow}>COMPARTE LA NOVEDAD</span><h3>De tu horno a su inbox.</h3><p>Comparte una campaña con quienes se suscribieron a tus emails. Puedes copiar el texto y enlace de un código desde sus acciones.</p><span className={styles.channel}><Icon name="mail" size={15} />Campañas por email</span><p className={styles.note}>Los SMS del sitio son avisos de pedidos y dependen de la aprobación de Twilio. No envían promociones.</p></div><div>{announcement}</div></div>}
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="coupon-editor-title" onCancel={e => { e.preventDefault(); if (!busy) setOpen(false); }}>
      {open && <form onSubmit={save}>
        <header className={styles.editorHeader}><div><span className={styles.eyebrow}>CREA · COMPARTE · MIDE</span><h3 id="coupon-editor-title">{editing ? `Editar ${editing}` : "Preparar un cupón"}</h3></div><button type="button" className={styles.close} aria-label="Cerrar editor" disabled={busy} onClick={() => setOpen(false)}><Icon name="x" size={20} /></button></header>
        <div className={styles.editorBody}><div className={styles.fields}>
          <fieldset disabled={busy}><legend><span>01</span>Identidad de la campaña</legend><div className={styles.fieldGrid}><label>Código<input ref={codeInput} className="field" required minLength={3} maxLength={40} pattern="[A-Za-z0-9_-]{3,40}" disabled={!!editing} value={form.code} onChange={e => change("code", e.target.value.toUpperCase())} placeholder="NOTIG10" /><small>Incluido en su enlace; también puede introducirse al pagar.</small></label><label>Campaña (interno)<input ref={campaignInput} className="field" maxLength={80} value={form.partner} onChange={e => change("partner", e.target.value)} placeholder="Instagram, evento, colaboración…" /><small>Tu etiqueta para comparar resultados.</small></label></div></fieldset>
          <fieldset disabled={busy}><legend><span>02</span>Elige el beneficio</legend><div className={styles.discountTypes}>{([{ type: "fixed", title: "Monto fijo", hint: "Dólares de descuento", icon: "tag" }, { type: "percent", title: "Porcentaje", hint: "% sobre productos", icon: "gift" }, { type: "shipping", title: "Delivery gratis", hint: "Cubre el envío", icon: "truck" }, { type: "none", title: "Sin descuento directo", hint: "Regalos y otros beneficios", icon: "medialuna" }] as const).map(t => <label key={t.type} data-selected={form.type === t.type}><input type="radio" name="coupon-type" value={t.type} checked={form.type === t.type} onChange={() => change("type", t.type)} /><Icon name={t.icon} size={20} /><strong>{t.title}</strong><small>{t.hint}</small></label>)}</div><div className={styles.fieldGrid}>{!form.bundlePrice && form.type !== "shipping" && form.type !== "none" && <label>{form.type === "fixed" ? "Descuento (USD)" : "Porcentaje"}<input className="field" type="number" min={form.type === "fixed" ? "0.01" : "1"} max={form.type === "percent" ? 100 : undefined} step={form.type === "fixed" ? "0.01" : "1"} required value={form.value} onChange={e => change("value", e.target.value)} placeholder={form.type === "fixed" ? "5.00" : "10"} /></label>}<label>Compra mínima (USD)<input className="field" type="number" min="0" step="0.01" value={form.min} onChange={e => change("min", e.target.value)} placeholder="0 = sin mínimo" /></label></div></fieldset>
          <fieldset disabled={busy}><legend>Combo a precio fijo (opcional)</legend><p className={styles.note}>Para Thanksgiving: 6 clásicas + 6 rellenas exactamente, solo para la fecha elegida. Delivery se cobra aparte. Si lo dejas vacío, es un cupón normal.</p><div className={styles.fieldGrid}><label>Precio del combo (USD)<input className="field" type="number" min="0" step="0.01" value={form.bundlePrice} onChange={e => change("bundlePrice", e.target.value)} placeholder="35.00" /></label><label>Fecha exclusiva de entrega<input className="field" type="date" required={!!form.bundlePrice} value={form.bundleDate} onChange={e => change("bundleDate", e.target.value)} /></label><label>Clásicas<select className="field" value={form.bundleClassic} onChange={e => change("bundleClassic", e.target.value)}>{catalog.filter(p => p.unit === "dozen").map(p => <option value={p.id} key={p.id}>{p.nameEs}</option>)}</select></label></div><strong>Rellenas permitidas para las seis unidades</strong><div className={styles.productChoices}>{catalog.filter(p => p.unit === "unit").map(p => <label key={p.id}><input type="checkbox" checked={form.bundleFilled.includes(p.id)} onChange={e => change("bundleFilled", e.target.checked ? [...form.bundleFilled, p.id] : form.bundleFilled.filter(id => id !== p.id))} />{p.nameEs}</label>)}</div><small>La promoción exige un carrito de 12 unidades y no se combina con regalos u otros descuentos del mismo cupón.</small></fieldset>
          <PromotionOptions form={form} catalog={catalog} busy={busy} onChange={patch => setForm(f => ({ ...f, ...patch }))} />
          <fieldset disabled={busy}><legend><span>04</span>Fechas y disponibilidad</legend><div className={styles.fieldGrid}><label>Válido desde<input className="field" type="date" value={form.start} onChange={e => change("start", e.target.value)} /></label><label>Último día válido<input className="field" type="date" min={form.start || undefined} value={form.end} onChange={e => change("end", e.target.value)} /></label><label>Límite total de usos<input className="field" type="number" min="0" step="1" value={form.limit} onChange={e => change("limit", e.target.value)} placeholder="0 = sin límite" /><small>Compartido entre todos los clientes.</small></label></div><label className={styles.activation}><input type="checkbox" name="promotion-active" checked={form.active} onChange={e => change("active", e.target.checked)} /><span><strong>Habilitar según las fechas indicadas</strong><small>{form.active ? "Podrá usarse según sus fechas y usos restantes." : "Se guardará en pausa. Puedes activarlo después."}</small></span></label><p className={styles.note}>Fechas en horario de Nueva York. El mínimo se calcula sobre productos. {form.type === "shipping" ? "Delivery gratis cubre el envío." : "El descuento se aplica a productos, sin delivery."}</p></fieldset>
        </div><aside className={styles.preview}><span className={styles.eyebrow}>VISTA PREVIA</span><div className={styles.ticket}><Icon name="medialuna" size={48} /><span>NOT A CROISSANT</span><strong>{deal(draftCoupon)}</strong><code>{normalizeCode(form.code) || "TU-CODIGO"}</code><small>{form.min && Number(form.min) > 0 ? `Compra mínima ${fmtCents(cents(form.min))}` : "Sin compra mínima"}</small><small>{form.firstPurchaseOnly ? "Solo primera compra" : form.giftsFirstPurchaseOnly && !Number(form.customerLimit) ? "Descuento en cada pedido" : form.customerLimit && Number(form.customerLimit) > 0 ? `${form.customerLimit} usos por cliente` : "Sin límite por cliente"}</small><small>{form.requireAccount ? "Cuenta obligatoria · correo verificado" : "Invitados permitidos"}</small>{form.giftsFirstPurchaseOnly && <small>Primera compra: descuento + regalo. Siguientes compras: {deal({ type: form.type, value: draftCoupon.value, freeShipping: form.freeShipping, gifts: [] })}.</small>}{form.gifts.map((g, i) => <small key={i}>{g.units} u · {catalog.find(p => p.id === g.productId)?.nameEs || "Elige el regalo"} · Regalo</small>)}<small>{form.active ? "Habilitado según fechas" : "Borrador en pausa"}</small></div><h4>Prueba el descuento</h4><label>Productos de ejemplo (USD)<input className="field" type="number" min="0" step="0.01" value={example} onChange={e => setExample(e.target.value)} /></label>{form.discountProductIds.length > 0 && <label>De ellos, productos con descuento (USD)<input className="field" type="number" min="0" step="0.01" value={eligibleExample} onChange={e => setEligibleExample(e.target.value)} /></label>}{(form.type === "shipping" || form.freeShipping) && <label>Delivery de ejemplo (USD)<input className="field" type="number" min="0" step="0.01" value={delivery} onChange={e => setDelivery(e.target.value)} /></label>}<dl><div><dt>Productos</dt><dd>{fmtCents(cents(example))}</dd></div>{(form.type === "shipping" || form.freeShipping) && <div><dt>Delivery</dt><dd>{fmtCents(sampleDelivery)}</dd></div>}<div><dt>Descuento</dt><dd>−{fmtCents(saving)}</dd></div><div className={styles.previewTotal}><dt>Total de ejemplo</dt><dd>{fmtCents(cents(example) + sampleDelivery - saving)}</dd></div></dl>{!eligible && <p className={styles.note}>Este importe todavía no alcanza la compra mínima.</p>}<p className={styles.note}>Simulación {(form.type === "shipping" || form.freeShipping) ? "con el delivery de ejemplo" : "sin delivery"}, sin propinas ni cargos de tarjeta. Los regalos se añaden por $0. No comprueba clientes, stock, vigencia ni usos restantes.</p></aside></div>
        <footer className={styles.editorFooter}>{error && <div role="alert" className={styles.alert}>{error}</div>}<span>{editing ? "El código y su historial se conservan." : "Nada se guarda hasta que confirmes."}</span><div><button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>Cancelar</button><button className="btn btn-terracotta" disabled={busy}>{busy ? "Guardando…" : editing ? "Guardar cambios" : "Crear cupón"}</button></div></footer>
      </form>}
    </dialog>
  </section>;
}

"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
const PromotionAnalytics = dynamic(() => import("./PromotionAnalytics"), { ssr: false, loading: () => <p>Cargando resultados…</p> });
import type { Coupon, CouponType } from "@/lib/types";
import { couponDate, couponDateBoundary, couponStatus, normalizeCode } from "@/lib/coupon";
import { fmtCents } from "@/lib/format";

export interface CouponActions {
  list: () => Promise<Coupon[]>;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
  remove: (code: string) => Promise<boolean>;
}
const empty = { code: "", type: "fixed" as CouponType, value: "", min: "", limit: "", start: "", end: "", partner: "", cap: "", notes: "", active: false };
const deal = (c: Coupon) => c.type === "shipping" ? "Delivery gratis" : c.type === "percent" ? `${c.value}% de descuento` : `${fmtCents(c.value)} de descuento`;

export default function CouponsTab({ actions }: { actions: CouponActions }) {
  const [view, setView] = useState("codes");
  const [copyFallback, setCopyFallback] = useState("");
  const [listError, setListError] = useState(false);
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
  const change = (key: keyof typeof empty, value: string | boolean) => setForm(f => ({ ...f, [key]: value }));
  async function reload() {
    setLoading(true); setListError(false); setError("");
    try { setCoupons((await actions.list()).sort((a,b) => b.createdAt-a.createdAt)); }
    catch (e) { setListError(true); setError(e instanceof Error ? e.message : "No se pudieron cargar los cupones."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function edit(c?: Coupon, duplicate = false) {
    setError(""); setNotice(""); setEditing(c && !duplicate ? c.code : null);
    setForm(c ? { code: duplicate ? "" : c.code, type: c.type, value: String(c.type === "fixed" ? c.value / 100 : c.value), min: String(c.minCents / 100), limit: String(c.usageLimit), start: couponDate(c.startsAt), end: couponDate(c.expiresAt), partner: c.partner || "", cap: c.maxDiscountCents ? String(c.maxDiscountCents / 100) : "", notes: c.notes || "", active: duplicate ? false : c.active } : empty);
    setView("codes"); setOpen(true);
    if (duplicate && c?.memberGroupId) setNotice("La copia será una promoción normal sin verificación de membresía. Usa un código nuevo; se crea en pausa.");
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const start = couponDateBoundary(form.start), end = couponDateBoundary(form.end, true);
      if ((start !== null && !Number.isFinite(start)) || (end !== null && !Number.isFinite(end)) || (start !== null && end !== null && start > end)) throw new Error("Revisa las fechas de vigencia.");
      if (form.type === "percent" && form.cap && (!Number.isFinite(Number(form.cap)) || Number(form.cap) <= 0)) throw new Error("Indica un tope de descuento positivo.");
      const ok = await actions.save({ code: normalizeCode(form.code), type: form.type,
        value: form.type === "shipping" ? 0 : Math.round(Number(form.value) * (form.type === "fixed" ? 100 : 1)),
        minCents: Math.round(Number(form.min) * 100), usageLimit: Number(form.limit),
        startsAt: couponDateBoundary(form.start), expiresAt: couponDateBoundary(form.end, true),
        partner: form.partner, notes: form.notes, maxDiscountCents: form.type === "percent" && form.cap ? Math.round(Number(form.cap) * 100) : null, active: form.active, createOnly: !editing, editOnly: !!editing,
      });
      if (!ok) throw new Error("No se pudo guardar el cupón.");
      setOpen(false); setNotice(form.active ? "Cupón guardado. Su disponibilidad depende de las fechas y los usos restantes." : "Cupón guardado en pausa. Todavía no puede utilizarse.");
      await reload();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); }
    finally { setBusy(false); }
  }
  async function toggle(c: Coupon) {
    setBusy(true); setError(""); setNotice("");
    try {
      if (!await actions.save({ ...c, active: !c.active, editOnly: true })) throw new Error("No se pudo cambiar el estado.");
      await reload(); setNotice(c.active ? `${c.code} está pausado.` : `${c.code} está habilitado según su vigencia y usos.`);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo cambiar el estado."); }
    finally { setBusy(false); }
  }
  async function remove(c: Coupon) {
    if (!confirm(`¿Borrar ${c.code}? Solo se pueden borrar cupones que nunca se hayan utilizado.`)) return;
    setBusy(true); setError("");
    try { if (!await actions.remove(c.code)) throw new Error("No se pudo borrar."); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo borrar."); }
    finally { setBusy(false); }
  }
  const visible = coupons.filter(c => `${c.code} ${c.partner || ""}`.toLowerCase().includes(search.toLowerCase()) && (filter === "Todos" || couponStatus(c) === filter));
  const field = { display: "grid", gap: 6, fontSize: 13 };
  const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 };
  return <section style={{ display: "grid", gap: 16 }} aria-label="Promociones">
    <header style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <div><h2 style={{ margin: 0 }}>Promociones</h2><p style={{ color: "var(--text-faint)", marginBottom: 0 }}>Descuentos claros, vigencia y control de usos. Un cupón por pedido.</p></div>
      <button className="btn btn-terracotta" disabled={busy} onClick={() => edit()}>Nuevo cupón</button>
    </header>
    <div role="tablist" aria-label="Vista de promociones" style={{display:'flex',gap:8}}><button type="button" role="tab" aria-selected={view==='codes'} className="btn" onClick={()=>setView('codes')}>Códigos y campañas</button><button type="button" role="tab" aria-selected={view==='results'} className="btn" onClick={()=>setView('results')}>Resultados y métricas</button></div>
    {view === 'results' ? loading || listError ? <div role={listError ? 'alert' : 'status'}>{listError ? 'No se pudieron cargar los códigos de campaña.' : 'Cargando códigos…'}{listError && <button className="btn" onClick={()=>void reload()}>Reintentar lista</button>}</div> : <PromotionAnalytics coupons={coupons} /> : <>
    <div style={grid}>
      {[['Activos', coupons.filter(c => couponStatus(c) === 'Activo').length], ['Programados', coupons.filter(c => couponStatus(c) === 'Programado').length], ['Usos registrados', coupons.reduce((n,c) => n+c.usedCount,0)]].map(([label,n]) => <div className="card" style={{padding:16}} key={label}><div style={{fontSize:24,fontWeight:800}}>{loading || listError ? '—' : n}</div><div>{label}</div></div>)}
    </div>
    <p style={{fontSize:12,color:'var(--text-faint)',margin:0}}>Los usos ocupan plazas al crear pedidos y no equivalen a cobros. En Resultados verás pagos, reservas y devoluciones por separado. Los códigos normales pueden compartirse: la etiqueta de campaña no verifica identidad ni limita usos por persona. La bienvenida por referido conserva su regla de primer pago confirmado.</p>
    {error && <div role="alert" style={{color:'var(--terracotta)'}}>{error}{listError && <button className="btn" onClick={()=>void reload()}>Reintentar lista</button>}</div>}
    {notice && <div role="status">{notice}</div>}
    {open && <form onSubmit={save} className="card" style={{padding:20,display:'grid',gap:16}}>
      <h3 style={{margin:0}}>{editing ? `Editar ${editing}` : 'Preparar un cupón'}</h3>
      <div style={grid}>
        <label style={field}>Código<input className="field" required minLength={3} maxLength={40} pattern="[A-Za-z0-9_-]{3,40}" disabled={!!editing || busy} value={form.code} onChange={e=>change('code',e.target.value.toUpperCase())} placeholder="BIENVENIDA5" /></label>
        <label style={field}>Campaña o colaboración (interno)<input className="field" maxLength={80} value={form.partner} onChange={e=>change('partner',e.target.value)} placeholder="Ej.: Colaboración octubre" /></label>
        <label style={field}>Tipo de descuento<select className="field" value={form.type} onChange={e=>change('type',e.target.value)}><option value="fixed">Monto fijo en dólares</option><option value="percent">Porcentaje</option><option value="shipping">Delivery gratis</option></select></label>
        {form.type !== 'shipping' && <label style={field}>{form.type==='fixed'?'Descuento (USD)':'Porcentaje'}<input className="field" type="number" min={form.type==='fixed'?'0.01':'1'} max={form.type==='percent'?100:undefined} step={form.type==='fixed'?'0.01':'1'} required value={form.value} onChange={e=>change('value',e.target.value)} placeholder={form.type==='fixed'?'5.00':'10'}/></label>}
        {form.type === 'percent' && <label style={field}>Tope de descuento (USD, opcional)<input className="field" type="number" min="0.01" step="0.01" value={form.cap} onChange={e=>change('cap',e.target.value)} placeholder="Sin tope" /></label>}
        <label style={field}>Compra mínima (USD)<input className="field" type="number" min="0" step="0.01" value={form.min} onChange={e=>change('min',e.target.value)} placeholder="Sin mínimo" /></label>
        <label style={field}>Límite total de usos<input className="field" type="number" min="0" step="1" value={form.limit} onChange={e=>change('limit',e.target.value)} placeholder="0 = sin límite" /></label>
        <label style={field}>Válido desde<input className="field" type="date" value={form.start} onChange={e=>change('start',e.target.value)} /></label>
        <label style={field}>Último día válido<input className="field" type="date" min={form.start || undefined} value={form.end} onChange={e=>change('end',e.target.value)} /></label>
      </div>
      <label style={field}>Notas de la campaña (solo panel)<textarea className="field" maxLength={500} value={form.notes} onChange={e=>change('notes',e.target.value)} placeholder="Dónde se comparte, objetivo y condiciones acordadas" /></label>
      <p style={{fontSize:12,margin:0,color:'var(--text-faint)'}}>Fechas en horario de Nueva York. El mínimo y los descuentos en dólares o porcentaje se aplican a productos, sin delivery. El límite de usos es compartido entre todos los clientes.</p>
      <label style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" checked={form.active} onChange={e=>change('active',e.target.checked)} />Habilitar según las fechas indicadas</label>
      <div style={{display:'flex',gap:10,flexWrap:'wrap'}}><button className="btn btn-terracotta" disabled={busy}>{busy?'Guardando…':editing?'Guardar cambios':'Crear cupón'}</button><button type="button" className="btn" disabled={busy} onClick={()=>setOpen(false)}>Cancelar</button></div>
    </form>}
    <div style={grid}>
      <label style={field}>Buscar<input className="field" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Código o campaña" /></label>
      <label style={field}>Estado<select className="field" value={filter} onChange={e=>setFilter(e.target.value)}>{['Todos','Activo','Programado','Pausado','Agotado','Vencido','Retirado'].map(s=><option key={s}>{s}</option>)}</select></label>
    </div>
    {loading ? <p>Cargando cupones…</p> : !visible.length ? <p>No hay cupones para mostrar.</p> : visible.map(c=><article className="card" key={c.code} style={{padding:18,display:'grid',gap:12}}>
      <div style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}><div><strong style={{fontSize:17}}>{c.code}</strong><div>{deal(c)}{c.memberGroupId ? ' · Programa anterior, sin nuevos usos' : ''}{c.type === 'percent' && c.maxDiscountCents ? ` · Tope ${fmtCents(c.maxDiscountCents)}` : ''}{c.partner ? ` · ${c.partner}` : ''}</div></div><strong style={{fontSize:12}}>{couponStatus(c)}</strong></div>
      <div style={{fontSize:13,color:'var(--text-faint)'}}>{c.minCents ? `Mínimo ${fmtCents(c.minCents)}` : 'Sin compra mínima'} · {c.usedCount}{c.usageLimit ? ` de ${c.usageLimit}` : ''} usos{c.usageLimit ? ` · ${Math.max(0,c.usageLimit-c.usedCount)} restantes` : ' · Sin límite total'}<br />{c.startsAt ? `Desde ${couponDate(c.startsAt)}` : 'Sin fecha de inicio'} · {c.expiresAt ? `Hasta ${couponDate(c.expiresAt)}` : 'Sin vencimiento'}</div>
      {c.notes && <p style={{fontSize:13,margin:0,whiteSpace:'pre-wrap'}}>{c.notes}</p>}
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        {!c.memberGroupId && <button className="btn" disabled={busy} onClick={()=>edit(c)}>Editar</button>}
        <button className="btn" disabled={busy} onClick={()=>edit(c,true)}>Duplicar</button>
        {(!c.memberGroupId || c.active) && <button className="btn" disabled={busy} onClick={()=>toggle(c)}>{c.active?'Pausar':'Habilitar'}</button>}
        {!c.memberGroupId && <button type="button" className="btn" onClick={async()=>{try{await navigator.clipboard.writeText(c.code);setNotice(`Código ${c.code} copiado.`);}catch{setCopyFallback(c.code);}}}>Copiar código</button>}
        {c.usedCount===0 && <button className="btn" disabled={busy} onClick={()=>remove(c)}>Borrar</button>}
      </div>
    </article>)}
    {copyFallback && <label>Copia este código<input className="field" readOnly value={copyFallback} onFocus={e=>e.target.select()} /></label>}
    </>}
  </section>;
}

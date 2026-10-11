"use client";

import { useEffect, useState } from "react";
import PromotionMetrics from "./PromotionMetrics";
import type { MemberGroup } from "@/lib/members";
import type { Coupon, CouponType } from "@/lib/types";
import { couponDate, couponDateBoundary, couponStatus, normalizeCode } from "@/lib/coupon";
import { fmtCents } from "@/lib/format";

export interface CouponActions {
  list: () => Promise<Coupon[]>;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
  remove: (code: string) => Promise<boolean>;
  metrics?: boolean;
}
const empty = { code: "", type: "fixed" as CouponType, value: "", min: "", limit: "", start: "", end: "", partner: "", memberGroupId: "", active: false };
const deal = (c: Coupon) => c.type === "shipping" ? "Delivery gratis" : c.type === "percent" ? `${c.value}% de descuento` : `${fmtCents(c.value)} de descuento`;

export default function CouponsTab({ actions, memberGroups = [] }: { actions: CouponActions; memberGroups?: MemberGroup[] }) {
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
    setLoading(true);
    try { setCoupons(await actions.list()); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudieron cargar los cupones."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function edit(c?: Coupon, duplicate = false) {
    setError(""); setNotice(""); setEditing(c && !duplicate ? c.code : null);
    setForm(c ? { code: duplicate ? "" : c.code, type: c.type, value: String(c.type === "fixed" ? c.value / 100 : c.value), min: String(c.minCents / 100), limit: String(c.usageLimit), start: couponDate(c.startsAt), end: couponDate(c.expiresAt), partner: c.partner || "", memberGroupId: c.memberGroupId || "", active: duplicate ? false : c.active } : empty);
    setOpen(true);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const ok = await actions.save({ code: normalizeCode(form.code), type: form.type,
        value: form.type === "shipping" ? 0 : Math.round(Number(form.value) * (form.type === "fixed" ? 100 : 1)),
        minCents: Math.round(Number(form.min) * 100), usageLimit: Number(form.limit),
        startsAt: couponDateBoundary(form.start), expiresAt: couponDateBoundary(form.end, true),
        partner: form.partner, memberGroupId: form.memberGroupId, active: form.active, createOnly: !editing, editOnly: !!editing,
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
  return <section style={{ display: "grid", gap: 16 }} aria-label="Códigos de promoción">
    <header style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <div><h2 style={{ margin: 0 }}>Códigos de promoción</h2><p style={{ color: "var(--text-faint)", marginBottom: 0 }}>Descuentos claros, vigencia y control de usos. Un cupón por pedido.</p></div>
      <button className="btn btn-terracotta" disabled={busy} onClick={() => edit()}>Nuevo cupón</button>
    </header>
    <div style={grid}>
      {[['Activos', coupons.filter(c => couponStatus(c) === 'Activo').length], ['Programados', coupons.filter(c => couponStatus(c) === 'Programado').length], ['Usos y reservas', coupons.reduce((n,c) => n+c.usedCount,0)]].map(([label,n]) => <div className="card" style={{padding:16}} key={label}><div style={{fontSize:24,fontWeight:800}}>{n}</div><div>{label}</div></div>)}
    </div>
    <p style={{fontSize:12,color:'var(--text-faint)',margin:0}}>El contador de disponibilidad incluye usos y reservas de pedidos; los cobros reales se muestran en el informe. Para compartir un código sin pedir carnet, elige «Cualquier cliente». La campaña es una etiqueta interna, no una verificación de membresía.</p>
    {actions.metrics && <PromotionMetrics coupons={coupons} />}
    {error && <div role="alert" style={{color:'var(--terracotta)'}}>{error}</div>}
    {notice && <div role="status">{notice}</div>}
    <h3 style={{margin:0}}>Gestionar códigos</h3>
    {open && <form onSubmit={save} className="card" style={{padding:20,display:'grid',gap:16}}>
      <h3 style={{margin:0}}>{editing ? `Editar ${editing}` : 'Preparar un cupón'}</h3>
      <div style={grid}>
        <label style={field}>Código<input className="field" required minLength={3} maxLength={40} pattern="[A-Za-z0-9_-]{3,40}" disabled={!!editing || busy} value={form.code} onChange={e=>change('code',e.target.value.toUpperCase())} placeholder="BIENVENIDA5" /></label>
        <label style={field}>Partner o campaña (interno)<input className="field" maxLength={80} value={form.partner} onChange={e=>change('partner',e.target.value)} placeholder="Ej.: SOCIO, Instagram, evento" /></label>
        <label style={field}>Quién puede usarlo<select className="field" value={form.memberGroupId} onChange={e=>change('memberGroupId',e.target.value)}><option value="">Cualquier cliente</option>{memberGroups.map(g=><option key={g.id} value={g.id}>Socios: {g.partner} · {g.team || 'General'}</option>)}{form.memberGroupId && !memberGroups.some(g=>g.id===form.memberGroupId) && <option value={form.memberGroupId}>Grupo restringido guardado</option>}</select></label>
        <label style={field}>Tipo de descuento<select className="field" value={form.type} onChange={e=>change('type',e.target.value)}><option value="fixed">Monto fijo en dólares</option><option value="percent">Porcentaje</option><option value="shipping">Delivery gratis</option></select></label>
        {form.type !== 'shipping' && <label style={field}>{form.type==='fixed'?'Descuento (USD)':'Porcentaje'}<input className="field" type="number" min={form.type==='fixed'?'0.01':'1'} max={form.type==='percent'?100:undefined} step={form.type==='fixed'?'0.01':'1'} required value={form.value} onChange={e=>change('value',e.target.value)} placeholder={form.type==='fixed'?'5.00':'10'}/></label>}
        <label style={field}>Compra mínima (USD)<input className="field" type="number" min="0" step="0.01" value={form.min} onChange={e=>change('min',e.target.value)} placeholder="Sin mínimo" /></label>
        <label style={field}>Límite total de usos<input className="field" type="number" min="0" step="1" value={form.limit} onChange={e=>change('limit',e.target.value)} placeholder="0 = sin límite" /></label>
        <label style={field}>Válido desde<input className="field" type="date" value={form.start} onChange={e=>change('start',e.target.value)} /></label>
        <label style={field}>Último día válido<input className="field" type="date" min={form.start || undefined} value={form.end} onChange={e=>change('end',e.target.value)} /></label>
      </div>
      <p style={{fontSize:12,margin:0,color:'var(--text-faint)'}}>Fechas en horario de Nueva York. El mínimo y los descuentos en dólares o porcentaje se aplican a productos, sin delivery. El límite de usos es compartido entre todos los clientes.</p>
      <label style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" checked={form.active} onChange={e=>change('active',e.target.checked)} />Habilitar según las fechas indicadas</label>
      <div style={{display:'flex',gap:10,flexWrap:'wrap'}}><button className="btn btn-terracotta" disabled={busy}>{busy?'Guardando…':editing?'Guardar cambios':'Crear cupón'}</button><button type="button" className="btn" disabled={busy} onClick={()=>setOpen(false)}>Cancelar</button></div>
    </form>}
    <div style={grid}>
      <label style={field}>Buscar<input className="field" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Código o partner" /></label>
      <label style={field}>Estado<select className="field" value={filter} onChange={e=>setFilter(e.target.value)}>{['Todos','Activo','Programado','Pausado','Agotado','Vencido'].map(s=><option key={s}>{s}</option>)}</select></label>
    </div>
    {loading ? <p>Cargando cupones…</p> : !visible.length ? <p>No hay cupones para mostrar.</p> : visible.map(c=><article className="card" key={c.code} style={{padding:18,display:'grid',gap:12}}>
      <div style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}><div><strong style={{fontSize:17}}>{c.code}</strong><div>{deal(c)}{c.memberGroupId ? ' · Solo socios verificados' : ''}{c.partner ? ` · ${c.partner}` : ''}</div></div><strong style={{fontSize:12}}>{couponStatus(c)}</strong></div>
      <div style={{fontSize:13,color:'var(--text-faint)'}}>{c.minCents ? `Mínimo ${fmtCents(c.minCents)}` : 'Sin compra mínima'} · {c.usedCount}{c.usageLimit ? ` de ${c.usageLimit}` : ''} usos/reservas{c.usageLimit ? ` · ${Math.max(0,c.usageLimit-c.usedCount)} restantes` : ' · Sin límite total'}<br />{c.startsAt ? `Desde ${couponDate(c.startsAt)}` : 'Sin fecha de inicio'} · {c.expiresAt ? `Hasta ${couponDate(c.expiresAt)}` : 'Sin vencimiento'}</div>
      <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        <button className="btn" onClick={async()=>{ try { await navigator.clipboard.writeText(c.code); setNotice(`${c.code} copiado.`); } catch { setError(`No se pudo copiar. Código: ${c.code}`); } }}>Copiar código</button>
        <button className="btn" disabled={busy} onClick={()=>edit(c)}>Editar</button>
        <button className="btn" disabled={busy} onClick={()=>edit(c,true)}>Duplicar</button>
        <button className="btn" disabled={busy} onClick={()=>toggle(c)}>{c.active?'Pausar':'Habilitar'}</button>
        {c.usedCount===0 && <button className="btn" disabled={busy} onClick={()=>remove(c)}>Borrar</button>}
      </div>
    </article>)}
  </section>;
}

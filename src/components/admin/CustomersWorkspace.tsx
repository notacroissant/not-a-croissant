"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Order } from '@/lib/types';
import type { CustomerMeta } from '@/app/api/admin/customer-meta/route';
import { adminCustomers, customerMatches, isUnregisteredCustomerKey, type AdminCustomer } from '@/lib/adminCustomers';
import { AUTO_BADGE_IDS, BUILTIN_BADGES, mergeBadges, type Badge } from '@/lib/badges';
import { MANUAL_USER_ID, isAccountId } from '@/lib/userDelete';
import { customerKeyOf } from '@/lib/customerKey';
import { fmtCents } from '@/lib/format';
import { formatPhoneInput, telHref } from '@/lib/phone';
import { waLink } from '@/lib/whatsapp';
import DeleteAccountBlock, { type DeleteAccountActions } from './DeleteAccountBlock';
import { TermsEditor } from "./PaymentTerms";
import { orderDue, invoiceCredit, dueText, nyDay } from "@/lib/paymentTerms";
import { websitePayment } from "@/lib/websiteSales";
import { paymentDate, newYorkDateTime } from "@/lib/paymentDate";
import CustomerRetention from './CustomerRetention';
import retention from './CustomerRetention.module.css';
import WorkTabs from './WorkTabs';
import OrderSummaryRow from './OrderSummaryRow';
import Icon, { IconLabel, type IconName } from '@/components/ui/Icon';
import HelpTip from '@/components/ui/HelpTip';
import styles from './customersWorkspace.module.css';
interface BadgeActions { list: () => Promise<Badge[]>; save: (patch: Record<string, unknown>) => Promise<boolean>; remove: (id:string) => Promise<boolean> }
interface MetaActions { list: () => Promise<CustomerMeta[]>; save: (patch: Record<string, unknown>) => Promise<boolean> }
type Patch = Partial<CustomerMeta> & { name?: string; phone?: string; email?: string };
const date = (ms: number) => new Intl.DateTimeFormat('es-US', { timeZone:'America/New_York', month:'short', day:'numeric', year:'numeric' }).format(ms);
const BADGE_ICONS: Record<string, IconName> = { vip:'sparkle', frecuente:'repeat', nuevo:'user', debe:'alert', mayorista:'box' };
function BadgePill({badge,active=true,onClick}: {badge:Badge;active?:boolean;onClick?:()=>void}) {
 const color = /^#[0-9a-f]{6}$/i.test(badge.color) ? badge.color : '#8a6a52';
 const builtin = Object.hasOwn(BADGE_ICONS,badge.id);
 const style = !builtin && active ? {backgroundColor:`${color}22`,borderColor:color} : undefined;
 const content = <><Icon name={onClick ? (active?'check':'plus') : (BADGE_ICONS[badge.id]||'tag')} size={14}/>{badge.label}</>;
 return onClick ? <button type="button" className={styles.badge} data-tone={badge.id} data-active={active} style={style} aria-pressed={active} onClick={onClick}>{content}</button> : <span className={styles.badge} data-tone={badge.id} data-active={active} style={style}>{content}</span>;
}
export default function CustomersWorkspace({anchor,onTab,orders,onOpen,badgeActions,metaActions,accountActions,seed,partial=false,loadHistory}: {anchor?:string;onTab?:(hash:string)=>void;loadHistory?:()=>void;partial?:boolean;orders:Order[];onOpen:(o:Order)=>void;badgeActions:BadgeActions;metaActions:MetaActions;accountActions:DeleteAccountActions;seed?:{q:string;n:number}|null}) {
 const [repeats,setRepeats]=useState(anchor === "recompra");
 const historyLoader=useRef(loadHistory);
 historyLoader.current=loadHistory;
 const [q,setQ]=useState(''),[view,setView]=useState('all'),[tag,setTag]=useState(''),[sort,setSort]=useState('recent');
 const [selected,setSelected]=useState<string|null>(null),[metas,setMetas]=useState<Record<string,CustomerMeta>>({}),[custom,setCustom]=useState<Badge[]>([]);
 const [error,setError]=useState(''),[loaded,setLoaded]=useState(false),[attempt,setAttempt]=useState(0);
 const actions=useRef({badgeActions,metaActions}); actions.current={badgeActions,metaActions};
 const returnFocus=useRef<HTMLButtonElement|null>(null),heading=useRef<HTMLHeadingElement|null>(null);
 useEffect(()=>{
   if(anchor === undefined) return;
   setSelected(null);
   setRepeats(anchor === "recompra");
   if(anchor === "recompra") historyLoader.current?.();
   if(anchor === "mayoristas"){setView("wholesale"); setQ(""); setTag("");}
   else if(anchor !== "recompra") setView(v=>v === "wholesale" ? "all" : v);
 },[anchor]);
 useEffect(()=>{ if(seed && !anchor){setRepeats(false);setQ(seed.q);setView('all');setTag('');setSelected(null);} },[seed,anchor]);
 useEffect(()=>{ if(selected) heading.current?.focus(); },[selected]);
 useEffect(()=>{let live=true;setError('');setLoaded(false); void Promise.all([actions.current.badgeActions.list(),actions.current.metaActions.list()]).then(([badges,list])=>{if(!live)return;setCustom(badges);setMetas(Object.fromEntries(list.map(m=>[m.key,m])));setLoaded(true);}).catch(()=>{if(live)setError('No pudimos cargar las notas y etiquetas. Reintenta antes de editarlas.');});return()=>{live=false;};},[attempt]);
 const allBadges=useMemo(()=>mergeBadges(custom),[custom]);
 const customers=useMemo(()=>adminCustomers(orders,metas),[orders,metas]);
 const current=customers.find(c=>c.key===selected || c.orders.some(o=>customerKeyOf(o)===selected));
 const byView=(c:AdminCustomer,key:string)=>key==='active'?c.active>0:key==='pending'?c.pending>0:key==='wholesale'?c.wholesale:true;
 const shown=customers.filter(c=>byView(c,view)&&(!tag||c.badges.includes(tag))&&customerMatches(c,q)).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):sort==='value'?b.paidCents-a.paidCents:b.lastAt-a.lastAt);
 async function reloadMetas(){try{const list=await metaActions.list();setMetas(Object.fromEntries(list.map(m=>[m.key,m])));}catch{setLoaded(false);setError('No se pudo actualizar la ficha. Reintenta para ver el estado actual.');}}
 async function save(key:string,patch:Patch){if(!loaded)throw Error('Espera a que se cargue la ficha.');if(!await metaActions.save({key,...patch}))throw Error('No se guardaron los cambios. Inténtalo de nuevo.');setMetas(previous=>{const next={...(previous[key]||{key}),key};if(patch.paymentTerms!==undefined)next.paymentTerms=patch.paymentTerms;if(patch.note!==undefined)next.note=patch.note?.trim()||null;if(patch.badges!==undefined)next.badges=patch.badges;if(patch.name!==undefined)next.nameOverride=patch.name.trim()||null;if(patch.phone!==undefined)next.phoneOverride=patch.phone.trim()||null;if(patch.email!==undefined)next.emailOverride=patch.email.trim().toLowerCase()||null;return {...previous,[key]:next};});}
 function back(){setSelected(null);setTimeout(()=>returnFocus.current?.focus(),0);}
 const inherited=metas[MANUAL_USER_ID];
 return <section className={styles.workspace} aria-label="Clientes">
  {error&&<div role="alert" className={styles.notice}>{error} <button className="btn" onClick={()=>setAttempt(a=>a+1)}>Reintentar</button></div>}
  {!loaded&&!error&&<p role="status">Cargando notas y etiquetas…</p>}
  <div hidden={!!current}>
   <div className={retention.switcher} role="group" aria-label="Secciones de clientes">
    <button type="button" aria-pressed={!repeats} onClick={()=>{setRepeats(false);onTab?.("");}}>Directorio</button>
    <button type="button" aria-pressed={repeats} onClick={()=>{if(onTab)onTab("recompra");else{setRepeats(true);loadHistory?.();}}}>Recompra</button>
   </div>
   {repeats ? <CustomerRetention customers={customers} partial={partial || !loaded} onOpen={(customer, focus)=>{returnFocus.current=focus;setSelected(customer.key);}} /> : <>
   <nav className={styles.filters} aria-label="Vistas de clientes">{[['all','Todos'],['active','Activos'],['pending','Por cobrar'],['wholesale','Mayoristas']].map(([key,label])=><button key={key} aria-pressed={view===key} onClick={()=>{setView(key);if(key==="wholesale"||anchor==="mayoristas")onTab?.(key==="wholesale"?"mayoristas":"");}}>{label} <strong>{customers.filter(c=>byView(c,key)).length}</strong></button>)}</nav>
   <div className={styles.toolbar}>
    <label className={styles.search}><span className="sr-only">Buscar clientes</span><input className="field" type="search" placeholder="Buscar cliente o contacto…" value={q} onChange={e=>setQ(e.target.value)}/></label>
    <details className={styles.more}><summary>Opciones{(tag||sort!=='recent')?' ·':''}</summary><div className={styles.options}>
     <label>Etiqueta<select className="field" value={tag} onChange={e=>setTag(e.target.value)}><option value="">Todas</option>{allBadges.map(b=><option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
     <label>Orden<select className="field" value={sort} onChange={e=>setSort(e.target.value)}><option value="recent">Actividad reciente</option><option value="name">Nombre A–Z</option><option value="value">Mayor importe cobrado</option></select></label>
     <div className={styles.manage}><BadgeManager custom={custom} actions={badgeActions} onReload={async()=>setCustom(await badgeActions.list())}/></div>
    </div></details>
   </div>
   <div className={styles.results}><span role="status">{shown.length} {shown.length===1?'cliente':'clientes'}</span>{(q||tag||view!=='all'||sort!=='recent')&&<button className="btn" onClick={()=>{setQ('');setTag('');setView('all');setSort('recent');onTab?.('');}}>Restablecer vista</button>}</div>
   <div className={styles.list}><div className={styles.columns} aria-hidden="true"><span>Cliente / contacto</span><span>Pedidos</span><span>Cobrado neto</span><span>Por cobrar</span><span>Último pedido</span></div>{shown.map(c=><button key={c.key} className={styles.row} aria-label={`Abrir cliente ${c.name}`} onClick={e=>{returnFocus.current=e.currentTarget;setSelected(c.key);}}><span className={styles.identity}><strong>{c.name||'Sin nombre'}</strong><small>{c.email||c.phone||'Sin contacto'}</small><span className={styles.tags}>{c.badges.slice(0,3).map(id=>{const badge=allBadges.find(b=>b.id===id);return badge?<BadgePill key={id} badge={badge}/>:null;})}{c.deletedAt&&<small>Cuenta eliminada</small>}</span></span><span><small className={styles.mobileLabel}>Pedidos</small><strong>{c.count}</strong><small>{c.active} activos</small></span><span><small className={styles.mobileLabel}>Cobrado neto</small>{fmtCents(c.paidCents)}</span><span><small className={styles.mobileLabel}>Por cobrar</small><strong>{fmtCents(c.pendingCents)}</strong><small>{c.pending} pendientes</small></span><span><small className={styles.mobileLabel}>Último pedido</small>{date(c.lastAt)}<small className={styles.open}>Abrir ficha →</small></span></button>)}</div>
   {!shown.length&&<p className={styles.empty}>No hay clientes en esta vista. Prueba otra búsqueda o filtro.</p>}
   <p className={styles.hint}>Datos de los pedidos cargados, sin pruebas. Cobrado neto incluye propinas y descuenta reembolsos. Los pedidos cancelados no se suman a «Por cobrar».</p>
   {(inherited?.note||(inherited?.badges||[]).length>0)&&<details className={styles.notice}><summary>Notas y etiquetas antiguas por asignar</summary><p>Estos datos pertenecían a la ficha compartida de pedidos manuales. Cópialos en el cliente correspondiente.</p><p>{inherited?.note}</p><p>{inherited?.badges?.map(id=>allBadges.find(b=>b.id===id)?.label||id).join(', ')}</p><button className="btn" onClick={()=>void save(MANUAL_USER_ID,{note:'',badges:[]}).catch(e=>setError(e.message))}>Ya lo copié, descartar</button></details>}
   </>}
  </div>
  {current&&<div><button className="btn" onClick={back}>← Volver a clientes</button><h2 ref={heading} tabIndex={-1}>{current.name}</h2><CustomerDetails key={current.key} c={current} allBadges={allBadges} ready={loaded} onSave={save} onOpen={onOpen} accountActions={accountActions} onDeleted={()=>void reloadMetas()}/></div>}
 </section>;
}
function CustomerDetails({c,allBadges,ready,onSave,onOpen,accountActions,onDeleted}: {c:AdminCustomer;allBadges:Badge[];ready:boolean;onSave:(key:string,patch:Patch)=>Promise<void>;onOpen:(o:Order)=>void;accountActions:DeleteAccountActions;onDeleted:()=>void}) {
 const [note,setNote]=useState(c.note),[form,setForm]=useState({name:c.name,phone:c.phone,email:c.email}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(''),[history,setHistory]=useState('all');
 useEffect(()=>setNote(c.note),[c.note]);
 useEffect(()=>setForm({name:c.name,phone:c.phone,email:c.email}),[c.name,c.phone,c.email]);
 const wa=waLink(c.phone,`Hola ${c.name}, te escribo de Not a Croissant`);
 async function save(patch:Patch,message:string){setBusy(true);setError('');setSaved('');try{await onSave(c.key,patch);setSaved(message);}catch(e){setError(e instanceof Error?e.message:'No se pudo guardar.');}finally{setBusy(false);}}
 const today = nyDay();
 const orders=c.orders.filter(o=>history==='all'||(history==='pending'?orderDue(o)>0:o.status<4&&!o.cancelledAt&&o.paymentStatus!=='refunded'));
 return <div className={styles.workspace}>
  <p>{c.email||'Sin email'} · {c.phone||'Sin teléfono'}{c.deletedAt?' · Cuenta eliminada':isUnregisteredCustomerKey(c.key)?' · Contacto sin cuenta':''}</p>
  <div className={styles.contact}>{wa&&<a className="btn" href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}{telHref(c.phone)&&<a className="btn" href={telHref(c.phone)!}>Llamar</a>}{c.email&&<a className="btn" href={`mailto:${encodeURIComponent(c.email)}`}>Email</a>}</div>
  <div className={styles.stats}><span><small>Pedidos</small><strong>{c.count}</strong></span><span><small>Activos</small><strong>{c.active}</strong></span><span><small>Cobrado neto</small><strong>{fmtCents(c.paidCents)}</strong></span><span><small>Por cobrar</small><strong>{fmtCents(c.pendingCents)}</strong></span></div>
  {error&&<p role="alert">{error}</p>}{saved&&<p role="status">{saved}</p>}
  {ready && !c.deletedAt && c.key !== '—' && <TermsEditor value={c.paymentTerms ?? null} busy={busy} save={paymentTerms=>void save({paymentTerms},'Plazo guardado para nuevos pedidos mayoristas.')} />}
  <WorkTabs label="Ficha del cliente" initial="orders" disabled={busy} items={[
   {key:'payments',label:'Cobros',content:<section className={styles.workspace}>
    <p className={styles.hint}>Historial de los pedidos cargados. Los abonos corresponden al último estado verificado de la factura.</p>
    {c.orders.map(o=>{
      const paid = websitePayment(o), credit = invoiceCredit(o), due = orderDue(o), at = paymentDate(o);
      return <button key={o.id} type="button" className={styles.paymentRow} onClick={()=>onOpen(o)}>
        <strong>{o.orderNum} · {fmtCents(o.totalCents)}</strong>
        <span>{o.cancelledAt?'Cancelado':o.paymentStatus==='refunded'?'Reembolsado':o.status===4?'Entregado':'Sin entregar'}</span>
        <span>{credit?'Abono en factura':'Cobrado neto'} · {fmtCents(credit || paid.net)}{at ? ' · '+newYorkDateTime(at).slice(0,10) : ''}</span>
        {paid.refunds>0 && <span>Devuelto · {fmtCents(paid.refunds)}</span>}
        {due>0 && <b>Saldo {fmtCents(due)} · {dueText(o,today)}</b>}
      </button>;
    })}
   </section>},
   {key:'orders',label:'Pedidos',content:<><div className={styles.filters}>{[['all','Todos'],['active','Activos'],['pending','Por cobrar']].map(([key,label])=><button key={key} aria-pressed={history===key} onClick={()=>setHistory(key)}>{label}</button>)}</div><div className={styles.history}>{orders.map(o=><OrderSummaryRow key={o.id} order={o} onOpen={onOpen}/>)}</div>{!orders.length&&<p>No hay pedidos en esta vista.</p>}</>},
   {key:'data',label:'Datos de contacto',content:<form onSubmit={e=>{e.preventDefault();void save(form,'Datos guardados.');}}><fieldset className={styles.form} disabled={!ready||busy}><label>Nombre<input className="field" required maxLength={120} value={form.name} onChange={e=>{setSaved('');setForm({...form,name:e.target.value});}}/></label><label>Teléfono<input className="field" type="tel" maxLength={40} value={form.phone} onChange={e=>{setSaved('');setForm({...form,phone:formatPhoneInput(e.target.value)});}}/></label><label>Email<input className="field" type="email" maxLength={200} value={form.email} onChange={e=>{setSaved('');setForm({...form,email:e.target.value});}}/></label><p className={styles.hint}>Estos datos se usan en la ficha. No cambian el email de acceso ni los datos de pedidos anteriores.</p><button className="btn btn-primary" type="submit">{busy?'Guardando…':'Guardar datos'}</button></fieldset></form>},
   {key:'notes',label:'Notas y etiquetas',content:<><fieldset className={styles.form} disabled={!ready||busy}><label>Nota interna<textarea className="field" rows={4} maxLength={500} value={note} onChange={e=>{setSaved('');setNote(e.target.value);}} placeholder="Preferencias y detalles para el equipo"/></label><button className="btn btn-primary" onClick={()=>void save({note},'Nota guardada.')}>{busy?'Guardando…':'Guardar nota'}</button><strong>Etiquetas</strong><div className={styles.tags}>{allBadges.map(b=>AUTO_BADGE_IDS.has(b.id)?(c.autoBadges.includes(b.id)?<span key={b.id}><BadgePill badge={b}/> <small>automática</small></span>:null):<BadgePill key={b.id} badge={b} active={c.manualBadges.includes(b.id)} onClick={()=>void save({badges:c.manualBadges.includes(b.id)?c.manualBadges.filter(id=>id!==b.id):[...c.manualBadges,b.id]},'Etiquetas guardadas.')}/>)}</div><p className={styles.hint}>«Nuevo» y «Frecuente» se calculan según los pedidos cargados.</p></fieldset>
    {c.linkedMeta.filter(m=>m.note||m.badges?.length).map(m=><div className={styles.notice} key={m.key}>
     <strong>Notas y etiquetas de una ficha anterior</strong>
     {m.note&&<p>{m.note}</p>}
     <div className={styles.tags}>{(m.badges??[]).map(id=>{const badge=allBadges.find(b=>b.id===id);return badge?<BadgePill key={id} badge={badge}/>:null;})}</div>
    </div>)}</>}
  ]}/>
  {ready&&isAccountId(c.key)&&!c.deletedAt&&<details className={styles.notice}><summary>Administrar cuenta</summary><DeleteAccountBlock uid={c.key} fallbackName={c.name} actions={accountActions} onDeleted={onDeleted}/></details>}
 </div>;
}
function BadgeManager({ custom, actions, onReload }: { custom: Badge[]; actions: BadgeActions; onReload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [emoji, setEmoji] = useState("");
  const [color, setColor] = useState("#c65d3b");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    if (!label.trim()) return;
    setBusy(true); setError("");
    try {
      const ok = await actions.save({ label: label.trim(), emoji: emoji.trim() || undefined, color });
      if (!ok) throw new Error("No se pudo crear la etiqueta.");
      setLabel(""); setEmoji(""); await onReload();
    } catch { setError("No se pudo guardar o actualizar la etiqueta. Inténtalo de nuevo."); } finally { setBusy(false); }
  }
  async function del(b: Badge) {
    if (!confirm(`¿Borrar la etiqueta "${b.label}"? (no se saca de los clientes que ya lo tienen)`)) return;
    setBusy(true); setError("");
    try { if (!await actions.remove(b.id)) throw new Error(); await onReload(); } catch { setError("No se pudo eliminar o actualizar la etiqueta."); } finally { setBusy(false); }
  }

  if (!open) {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flex: "none" }}>
        <button onClick={() => setOpen(true)} className="btn" style={{ background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .2)", color: "var(--ink)", padding: "11px 14px", fontSize: 13, fontWeight: 700, textAlign: "left" }}>
          <IconLabel name="tag" size={14}>Administrar etiquetas ▾</IconLabel>
        </button>
        <HelpTip align="left" text="Los badges son etiquetas para organizar clientes (VIP, Debe, Mayorista…). Crea los tuyos con nombre, emoji y color. “Nuevo” y “Frecuente” se asignan solos." />
      </span>
    );
  }

  return (
    <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}><IconLabel name="tag" size={14}>Etiquetas</IconLabel></div>
        <button onClick={() => setOpen(false)} style={{ background: "none", border: "none", color: "var(--text-faint)", cursor: "pointer", fontSize: 13 }}>ocultar ▲</button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        {BUILTIN_BADGES.map((b) => (
          <span key={b.id} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            <BadgePill badge={b} />
            {AUTO_BADGE_IDS.has(b.id) && <span style={{ fontSize: 9, fontWeight: 700, color: "var(--text-faint)", letterSpacing: ".06em", textTransform: "uppercase" }}>auto</span>}
          </span>
        ))}
        {custom.map((b) => (
          <span key={b.id} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            <BadgePill badge={b} />
            <button disabled={busy} onClick={() => del(b)} style={{ background: "none", border: "none", color: "var(--text-faint)", cursor: "pointer", fontSize: 13, padding: 0 }} aria-label="Borrar etiqueta">✕</button>
          </span>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Crear etiqueta:</div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input className="field" value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="🙂" maxLength={2} style={{ width: 56, textAlign: "center" }} />
        <input className="field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nombre de la etiqueta" style={{ flex: 1, minWidth: 120 }} maxLength={24} />
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 40, height: 40, border: "1px solid var(--line)", borderRadius: 10, background: "#fff", padding: 2, flex: "none" }} aria-label="Color" />
        <button onClick={add} className="btn btn-terracotta" disabled={busy || !label.trim()} style={{ padding: "10px 16px", fontSize: 13 }}>
          {busy ? "…" : "Crear"}
        </button>
      </div>
    </div>
  );
}


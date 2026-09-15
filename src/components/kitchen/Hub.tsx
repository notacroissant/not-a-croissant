"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { masDias } from "@/lib/agenda";
import { kitchenDate, PREPARATION_LABEL, productionFor, STAGE_LABEL, unitLabel, validKitchenDate, type KitchenData, type KitchenOrder, type KitchenStage, type Preparation } from "@/lib/kitchen";
import { kitchenDemo } from "@/lib/kitchenDemo";
import { useKitchen } from "./useKitchen";
import { useKitchenDevice } from "./useKitchenDevice";
import "./hub.css";

type View = "production" | "orders";
type Filter = KitchenStage | "all" | "undated" | "late" | "new";
type Confirm = { order: KitchenOrder; action: string; title: string; message: string; extra?: object };
const FILTERS: { id: Filter; label: string }[] = [{ id: "all", label: "Todos" }, { id: "review", label: "Por revisar" }, { id: "queued", label: "Por preparar" }, { id: "working", label: "En preparación" }, { id: "ready", label: "Listos" }, { id: "transit", label: "En reparto" }, { id: "done", label: "Entregados" }, { id: "excluded", label: "Excluidos" }];
function shortDate(date: string) { return new Date(`${date}T12:00:00Z`).toLocaleDateString("es-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); }

export default function Hub({ demo = false }: { demo?: boolean }) {
  const auth = useAuth();
  const [date, setDate] = useState("");
  const [today, setToday] = useState("");
  const [followToday, setFollowToday] = useState(true);
  useEffect(() => {
    const update = () => { const next = kitchenDate(); setToday(next); if (followToday) setDate(next); };
    update(); const timer = setInterval(update, 30000); return () => clearInterval(timer);
  }, [followToday]);
  const real = useKitchen(date, demo);
  const [sample, setSample] = useState<KitchenData | null>(null);
  useEffect(() => { if (demo && date) setSample(previous => previous ? { ...previous, date } : kitchenDemo(date)); }, [demo, date]);
  const data = demo ? sample : real.data;
  const device = useKitchenDevice(!demo && real.newOrders.length > 0);
  const [view, setView] = useState<View>("production");
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [message, setMessage] = useState("");
  const [configOpen, setConfigOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [trayInput, setTrayInput] = useState("");
  const disabled = !demo && (real.stale || !!real.busy || real.refreshing);
  const production = useMemo(() => productionFor(data?.orders ?? [], date), [data, date]);
  const dayOrders = data?.orders.filter(o => o.date === date) ?? [];
  const undated = data?.orders.filter(o => !o.date && o.stage !== "excluded" && o.status < 4) ?? [];
  const late = data?.orders.filter(o => o.date && o.date < today && o.stage !== "excluded" && o.status < 4) ?? [];
  const visible = (filter === "undated" ? undated : filter === "late" ? late : filter === "new" ? (data?.orders.filter(o => real.newOrders.includes(o.id)) ?? []) : dayOrders).filter(o =>
    (filter === "all" ? o.stage !== "excluded" : ["undated", "late", "new"].includes(filter) || o.stage === filter) &&
    `${o.orderNum} ${o.customerName} ${o.lines.map(l => l.name).join(" ")}`.toLowerCase().includes(search.toLowerCase()));
  const complete = data?.complete !== false && production.quantitiesComplete;
  function chooseDate(value: string) { if (validKitchenDate(value)) { setFollowToday(false); setDate(value); setFilter("all"); } }
  function showOrders(next: Filter) { setFilter(next); setView("orders"); }

  async function change(order: KitchenOrder, action: string, extra: object = {}) {
    if (demo) {
      setSample(previous => previous && ({ ...previous, orders: previous.orders.map(o => {
        if (o.id !== order.id) return o;
        if (action === "schedule") return { ...o, date, confirmed: true, reasons: o.paid ? [] : ["Pago pendiente · necesita autorización para preparar"], stage: o.paid ? "queued" : "review" };
        if (action === "approve") return { ...o, approved: true, stage: "queued", reasons: [] };
        const status = action === "undo" ? (o.undoStatus ?? 0) : (o.status === 2 && o.fulfillment === "pickup" ? 4 : Math.min(4, o.status + 1));
        return { ...o, status: status as KitchenOrder["status"], stage: ({ 0: "queued", 1: "working", 2: "ready", 3: "transit", 4: "done" } as const)[status as 0 | 1 | 2 | 3 | 4], canUndo: action !== "undo", undoStatus: action !== "undo" ? o.status : null };
      }) }));
      setMessage("Demostración: cambio simulado. No se modificó ningún pedido real."); setConfirm(null); return;
    }
    const ok = await real.change(order, action, extra);
    if (ok) { setMessage(action === "undo" ? "Estado corregido. Los avisos ya enviados no se retiran." : "Cambio guardado."); setConfirm(null); }
    else setMessage("No se confirmó el cambio. Revisa el aviso y el estado actualizado antes de repetirlo.");
  }
  function requestAdvance(o: KitchenOrder) {
    if (o.status >= 2) {
      const handoff = o.status === 2 && o.fulfillment === "delivery" ? "Enviar a reparto" : "Marcar como entregado";
      setConfirm({ order: o, action: "advance", title: handoff, message: `${o.orderNum} · ${o.customerName}. ${o.paymentPending ? "Aún está pendiente de pago. Confirmar autoriza entregar sin cobrar ahora." : "Confirma que el pedido salió del obrador o se entregó al cliente."}`, extra: { allowUnpaid: o.paymentPending } });
    } else void change(o, "advance");
  }
  async function configure(patch: { productId?: string; kind?: Preparation; trayCapacity?: number }) {
    if (demo) {
      setSample(d => d && ({ ...d, config: { ...d.config, ...(patch.trayCapacity !== undefined ? { trayCapacity: patch.trayCapacity } : {}), kinds: patch.productId ? { ...d.config.kinds, [patch.productId]: patch.kind! } : d.config.kinds }, products: d.products.map(p => p.id === patch.productId ? { ...p, kind: patch.kind! } : p), orders: d.orders.map(o => ({ ...o, lines: o.lines.map(l => l.productId === patch.productId ? { ...l, kind: patch.kind! } : l) })) }));
      setMessage("Configuración de demostración actualizada."); return;
    }
    if (await real.configure(patch)) setMessage("Configuración guardada.");
  }

  if (!demo && !auth.loading && auth.profile && !real.permitted) return <main className="kitchen-gate"><h1>Hub del obrador</h1><p>Necesitas una cuenta con acceso de obrador o administración.</p><Link href="/app/account">Volver a mi cuenta</Link><Link href="/demo/obrador">Ver demostración</Link></main>;
  return <main className="kitchen" aria-label="Hub del obrador">
    {demo && <div className="kitchen-demo">DEMOSTRACIÓN · pedidos ficticios · los botones no cambian la tienda <Link href="/app/obrador">Abrir obrador real →</Link></div>}
    <header className="kitchen-header">
      <div className="kitchen-brand"><span>NOT.</span><div><h1>Obrador</h1><p>Producción y pedidos</p></div></div>
      <div className="kitchen-tools">
        <span className={`kitchen-connection ${!demo && real.stale ? "is-stale" : ""}`} role="status">{demo ? "Datos de ejemplo" : !real.online ? "Sin conexión" : real.stale ? "Actualizando conexión" : "Conectado"}{data && !demo && <small>Actualizado {new Date(data.syncedAt).toLocaleTimeString("es-US", { hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" })}</small>}</span>
        <button onClick={() => void device.toggleSound()} aria-pressed={device.sound}>{device.sound ? "Sonido activo" : "Activar sonido"}</button>
        <button onClick={device.toggleAwake} aria-pressed={device.wantAwake}>{device.awake ? "Pantalla encendida" : device.wantAwake ? "Revisar pantalla" : "Mantener pantalla"}</button>
        <button onClick={() => void device.fullscreen()} aria-label="Alternar pantalla completa">⛶</button>
        <button onClick={() => setHelp(v => !v)} aria-expanded={help}>Ayuda</button>
        {data?.role === "admin" && <Link href="/app/admin">Panel ↗</Link>}
      </div>
    </header>
    {(real.error && !demo) && <div className="kitchen-warning" role="alert">{real.error} <button onClick={real.refresh}>Reintentar</button></div>}
    {!demo && real.actionError && <div className="kitchen-warning" role="alert">{real.actionError}<button onClick={real.clearActionError}>Entendido</button></div>}
    {!production.quantitiesComplete && <div className="kitchen-warning" role="alert">Hay pedidos en producción con cantidades o productos por revisar. Los totales están ocultos hasta corregirlos.<button onClick={() => showOrders("all")}>Revisar pedidos</button></div>}
    {!demo && data && real.stale && <div className="kitchen-warning" role="alert">Estos datos pueden estar desactualizados. Los cambios están pausados hasta recuperar la conexión.</div>}
    {device.deviceMessage && <div className="kitchen-warning" role="status">{device.deviceMessage}<button onClick={device.clearMessage}>Entendido</button></div>}
    {data?.complete === false && <div className="kitchen-warning" role="alert">Hay más pedidos de los que puede mostrar esta vista. Los totales están ocultos para evitar una producción incompleta. Revisa el panel.</div>}
    {!demo && real.newOrders.length > 0 && <div className="kitchen-new" role="status"><strong>{real.newOrders.length} pedido{real.newOrders.length > 1 ? "s" : ""} nuevo{real.newOrders.length > 1 ? "s" : ""} o confirmado{real.newOrders.length > 1 ? "s" : ""}</strong><button onClick={() => showOrders("new")}>Ver avisos</button><button onClick={() => { real.acknowledge(); if (filter === "new") setFilter("all"); }}>Revisado · silenciar</button></div>}
    {message && <div className="kitchen-message" role="status">{message}<button onClick={() => setMessage("")} aria-label="Cerrar aviso">×</button></div>}
    {help && <section className="kitchen-help"><h2>Cómo usar el obrador</h2><p>Elige el día de entrega. El resumen cuenta piezas reales: una docena son 12 y media docena son 6. Las rellenas ya están incluidas en el total de horno.</p><p>Los pedidos sin fecha confirmada o sin pago quedan en revisión. Administración puede autorizar su preparación sin marcar el pago como cobrado. Los pedidos de prueba, cancelados y reembolsados se excluyen.</p><p>“Por preparar” es lo que aún no empezaste; “En preparación” incluye hornear, rellenar o empaquetar. Los pedidos listos y entregados siguen en el total del día. Los congelados se apartan y empaquetan: no se suman al horno.</p><p>Activa el sonido con un toque y mantén esta pantalla visible. Los avisos se repiten cada 20 segundos hasta revisarlos. Si se pierde la conexión, el hub conserva la última lectura y pausa los cambios.</p><p>Para instalarlo en la tablet: abre este hub en Chrome y usa su menú → Añadir a la pantalla de inicio o Instalar aplicación. Al abrirlo seguirá pidiendo una cuenta autorizada.</p><Link href="/demo/obrador">Practicar con pedidos ficticios →</Link></section>}
    <section className="kitchen-datebar" aria-label="Día de producción">
      <div className="kitchen-date-picker"><button onClick={() => chooseDate(masDias(date, -1))} disabled={!date} aria-label="Día anterior">←</button><label>Fecha de entrega · Nueva York<input type="date" aria-label="Fecha de producción" value={date} onChange={e => chooseDate(e.target.value)} /></label><button onClick={() => chooseDate(masDias(date, 1))} disabled={!date} aria-label="Día siguiente">→</button></div>
      <div className="kitchen-quickdates"><button aria-pressed={date === today} onClick={() => { setFollowToday(true); setDate(today); setFilter("all"); }}>Hoy</button><button aria-pressed={date === (today && masDias(today, 1))} onClick={() => chooseDate(masDias(today, 1))}>Mañana</button>{today && [2, 3].map(n => <button key={n} onClick={() => chooseDate(masDias(today, n))} aria-pressed={date === masDias(today, n)}>{shortDate(masDias(today, n))}</button>)}</div>
      {!demo && <button disabled={real.refreshing} onClick={real.refresh}>{real.refreshing ? "Actualizando…" : "Actualizar"}</button>}
    </section>
    {!data || data.date !== date ? <div className="kitchen-empty" role="status"><h2>Cargando producción…</h2><p>Comprobando pedidos y disponibilidad.</p></div> : <>
      <div className="kitchen-summary" aria-label="Totales del día">
        <Summary label="Para hornear" total={complete ? production.bake : null} remaining={production.bakePending} color="bake" foot="Incluye clásicas y rellenas" />
        <Summary label="Entregar congeladas" total={complete ? production.frozen : null} remaining={production.frozenPending} color="frozen" foot="Separar y empaquetar · sin horno" />
        <div className="kitchen-stat filled"><div>De ellas, rellenas</div><strong>{complete ? production.filled : "—"}<span>u</span></strong><p>Incluidas arriba, no se suman otra vez</p><small>{production.firm.length} pedidos en producción</small></div>
      </div>
      <div className="kitchen-reviewbar"><button onClick={() => showOrders("review")}><b>{production.review.length}</b> por revisar para este día <span>{production.forecastBake} u de horno · {production.forecastFrozen} u congeladas, fuera del total</span></button>{undated.length > 0 && <button onClick={() => showOrders("undated")}>{undated.length} sin fecha</button>}{late.length > 0 && <button onClick={() => showOrders("late")}>{late.length} de días anteriores</button>}</div>
      <nav className="kitchen-viewbar" aria-label="Vista del obrador"><div><button aria-pressed={view === "production"} onClick={() => setView("production")}>Producción</button><button aria-pressed={view === "orders"} onClick={() => setView("orders")}>Pedidos · {dayOrders.filter(o => o.stage !== "excluded").length}</button></div><div>{data.role === "admin" && <button onClick={() => { setConfigOpen(v => !v); setTrayInput(String(data.config.trayCapacity || "")); }} aria-expanded={configOpen}>Organizar producción</button>}<button onClick={() => window.print()}>Imprimir</button></div></nav>
      {configOpen && data.role === "admin" && <section className="kitchen-config"><h2>Organizar producción</h2><p>Clasifica cada producto para contar correctamente horno y congelados. Los productos nuevos quedan pendientes hasta clasificarlos.</p><div className="kitchen-config-products">{[...data.products, ...data.orders.flatMap(o => o.lines).filter(l => !data.products.some(p => p.id === l.productId)).filter((l, i, a) => a.findIndex(x => x.productId === l.productId) === i).map(l => ({ id: l.productId, name: l.name, kind: l.kind }))].map(p => <label key={p.id}>{p.name}<select aria-label={`Preparación de ${p.name}`} value={p.kind} disabled={disabled} onChange={e => void configure({ productId: p.id, kind: e.target.value as Preparation })}>{Object.entries(PREPARATION_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>)}</div><form onSubmit={e => { e.preventDefault(); void configure({ trayCapacity: Number(trayInput) || 0 }); }}><label>Medialunas por bandeja<input aria-label="Unidades por bandeja" type="number" min="0" max="100" value={trayInput} placeholder="Sin estimación" onChange={e => setTrayInput(e.target.value)} /></label><button disabled={disabled}>Guardar bandeja</button></form><p>Es una estimación por cantidad. Comprueba el espacio de cada variedad; deja 0 para ocultarla.</p></section>}
      {view === "production" ? <section className="kitchen-production"><div className="kitchen-sectiontitle"><div><h2>Lista de producción</h2><p>{shortDate(date)} · todas las cantidades en unidades</p></div>{data.config.trayCapacity > 0 && complete && <p className="kitchen-trays"><b>{Math.ceil((production.bakePending + production.rows.filter(r => r.kind === "bake").reduce((n, r) => n + r.working, 0)) / data.config.trayCapacity)}</b> bandejas estimadas aún en producción<br/><small>Referencia: {data.config.trayCapacity} u por bandeja</small></p>}</div>
        {complete && production.rows.length > 0 ? <div className="kitchen-table-wrap"><table><thead><tr><th>Producto</th><th>Total del día</th><th>Por preparar</th><th>En preparación</th><th>Listo / entregado</th></tr></thead><tbody>{production.rows.map(r => <tr key={r.id} className={`kind-${r.kind}`}><th><span className="kitchen-kind">{PREPARATION_LABEL[r.kind]}</span>{r.name}</th><td><b>{r.total}</b><small>{unitLabel(r.total)}</small></td><td><b>{r.pending}</b></td><td>{r.working}</td><td>{r.ready}</td></tr>)}</tbody></table></div> : <div className="kitchen-empty"><h3>{complete ? "No hay producción confirmada para este día" : "Totales no disponibles"}</h3><p>{production.review.length ? "Hay pedidos por revisar. Confirma la fecha y el pago antes de preparar." : "Los pedidos aparecerán aquí cuando estén confirmados."}</p></div>}
        <p className="kitchen-footnote">Los totales del día incluyen lo ya listo y entregado. Usa “Por preparar” para saber lo que aún no empezaste.</p>
      </section> : <section className="kitchen-orders"><div className="kitchen-filters" aria-label="Filtrar pedidos">{FILTERS.map(f => <button key={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label} <span>{dayOrders.filter(o => f.id === "all" ? o.stage !== "excluded" : o.stage === f.id).length}</span></button>)}</div><div className="kitchen-order-search"><h2>{filter === "undated" ? "Pedidos sin fecha" : filter === "late" ? "Pendientes de días anteriores" : filter === "new" ? "Pedidos nuevos · todas las fechas" : "Pedidos del día"}</h2><input type="search" aria-label="Buscar pedido en el obrador" placeholder="Nº, cliente o producto" value={search} onChange={e => setSearch(e.target.value)} /></div><div className="kitchen-cards">{visible.map(o => <OrderCard key={o.id} order={o} disabled={disabled} admin={data.role === "admin"} date={date} onAdvance={() => requestAdvance(o)} onUndo={() => void change(o, "undo")} onSchedule={() => setConfirm({ order: o, action: "schedule", title: "Confirmar fecha", message: `${o.orderNum}: confirmar el ${shortDate(date)}. Se notificará al cliente.`, extra: { date } })} onApprove={() => setConfirm({ order: o, action: "approve", title: "Autorizar preparación sin pago", message: `${o.orderNum} se incluirá en producción para ${o.date ? shortDate(o.date) : "este día"}. El pago seguirá pendiente y la autorización quedará registrada.` })} />)}</div>{visible.length === 0 && <div className="kitchen-empty"><h3>No hay pedidos en esta vista</h3><p>Prueba otra fecha o estado.</p></div>}</section>}
    </>}
    {confirm && <Confirmation value={confirm} busy={disabled} onClose={() => setConfirm(null)} onConfirm={() => void change(confirm.order, confirm.action, confirm.extra)} />}
  </main>;
}

function Summary({ label, total, remaining, foot, color }: { label: string; total: number | null; remaining: number; foot: string; color: string }) {
  return <div className={`kitchen-stat ${color}`}><div>{label}</div><strong>{total ?? "—"}<span>u</span></strong><p>{foot}</p><small><b>{total === null ? "—" : remaining}</b> por preparar {total !== null && <span>· {unitLabel(total)} en total</span>}</small></div>;
}
function OrderCard({ order: o, admin, disabled, date, onAdvance, onUndo, onSchedule, onApprove }: { order: KitchenOrder; admin: boolean; disabled: boolean; date: string; onAdvance: () => void; onUndo: () => void; onSchedule: () => void; onApprove: () => void }) {
  const canAdvance = !["review", "excluded", "done"].includes(o.stage);
  const nextLabel = o.status === 0 ? "Empezar preparación" : o.status === 1 ? "Marcar listo" : o.status === 2 && o.fulfillment === "delivery" ? "Enviar a reparto" : "Marcar entregado";
  return <article className={`kitchen-order stage-${o.stage}`} aria-label={`Pedido ${o.orderNum}`}><header><b>{o.orderNum}</b><span>{STAGE_LABEL[o.stage]}</span></header><h3>{o.customerName}</h3><p className="kitchen-order-meta">{o.fulfillment === "delivery" ? "Reparto" : "Retiro"} · {o.date ? shortDate(o.date) : "Sin fecha"}{o.confirmed ? " · confirmada" : " · por confirmar"}</p><ul>{o.lines.map((l, i) => <li key={`${l.productId}-${i}`}><strong>{l.units ?? "?"}<small>u</small></strong><div>{l.name}<small className={`kind-${l.kind}`}>{PREPARATION_LABEL[l.kind]}</small></div></li>)}</ul>{o.note && <p className="kitchen-order-note">{o.note}</p>}<p className={`kitchen-payment ${o.paymentPending ? "is-pending" : ""}`}>{o.paid ? "Pago confirmado" : o.approved ? "Preparación autorizada · pago pendiente" : "Pago pendiente"}</p>{o.reasons.length > 0 && <ul className="kitchen-reasons">{o.reasons.map(r => <li key={r}>{r}</li>)}</ul>}
    <footer>{canAdvance && <button className="kitchen-primary" disabled={disabled || (o.status >= 2 && !o.paid && !admin)} onClick={onAdvance}>{nextLabel} →</button>}{o.stage === "review" && admin && <>{!o.confirmed && <button disabled={disabled || !date} onClick={onSchedule}>Confirmar {date && shortDate(date)}</button>}{o.confirmed && o.paymentPending && !o.approved && <button disabled={disabled} onClick={onApprove}>Autorizar sin pago</button>}</>}{o.canUndo && <button disabled={disabled} onClick={onUndo}>Deshacer último avance</button>}{o.stage === "review" && !admin && <p>Administración debe revisar este pedido.</p>}</footer></article>;
}
function Confirmation({ value, busy, onClose, onConfirm }: { value: Confirm; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); return () => ref.current?.close(); }, []);
  return <dialog ref={ref} className="kitchen-dialog" aria-labelledby="kitchen-confirm-title" onCancel={onClose}><h2 id="kitchen-confirm-title">{value.title}</h2><p>{value.message}</p><div><button disabled={busy} onClick={onClose}>Volver</button><button className="kitchen-primary" disabled={busy} onClick={onConfirm}>{busy ? "Guardando…" : "Confirmar"}</button></div></dialog>;
}

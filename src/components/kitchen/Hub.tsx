"use client";
import { useEffect, useMemo, useState } from "react";
import { matchesSlot, timeSlotLabel, type TimeSlot, type SlotFilter } from "@/lib/serviceSchedule";
import Link from "next/link";
import Image from "next/image";
import Icon from "@/components/ui/Icon";
import { useAuth } from "@/context/AuthContext";
import { masDias } from "@/lib/agenda";
import { PREPARATION_LABEL, canMarkKitchenReady, compareKitchenPriority, needsKitchenAttention, productionFor, validKitchenDate, type KitchenData, type KitchenOrder, type Preparation } from "@/lib/kitchen";
import { kitchenDemo } from "@/lib/kitchenDemo";
import { useKitchen } from "./useKitchen";
import { useKitchenDevice } from "./useKitchenDevice";
import { useKitchenToday } from "./useKitchenToday";
import { useKitchenNavigation } from "./useKitchenNavigation";
import ProductionSummary from "./ProductionSummary";
import ProductionTable from "./ProductionTable";
import OrderList from "./OrderList";
import OrdersOverview from "./OrdersOverview";
import Confirmation, { handoffConfirmation, kitchenChangeMessage, reviewConfirmation, type KitchenConfirmation } from "./Confirmation";
import type { KitchenFilter as Filter } from "@/lib/kitchenNavigation";
import "./hub.css";

const FILTERS: { id: Filter; label: string }[] = [{ id: "active", label: "Por atender" }, { id: "review", label: "Por revisar" }, { id: "queued", label: "Por preparar" }, { id: "ready", label: "Listos" }, { id: "done", label: "Entregados" }];
const MORE_FILTERS: { id: Filter; label: string }[] = [{ id: "working", label: "En preparación" }, { id: "transit", label: "En reparto" }, { id: "all", label: "Todos" }, { id: "excluded", label: "Excluidos" }];
function shortDate(date: string) { return new Date(`${date}T12:00:00Z`).toLocaleDateString("es-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); }

export default function Hub({ demo = false }: { demo?: boolean }) {
  const auth = useAuth();
  const today = useKitchenToday();
  const location = useKitchenNavigation();
  const date = location.date || today;
  const { view, filter } = location;
  const setView = (view: "production" | "orders") => location.navigate({ view });
  const setFilter = (filter: Filter) => location.navigate({ filter });
  const real = useKitchen(date, demo);
  const [sample, setSample] = useState<KitchenData | null>(null);
  useEffect(() => { if (demo && date) setSample(previous => previous ? { ...previous, date } : kitchenDemo(date)); }, [demo, date]);
  const data = demo ? sample : real.data;
  const device = useKitchenDevice(!demo && real.newOrders.length > 0);
  const [search, setSearch] = useState("");
  const [confirm, setConfirm] = useState<KitchenConfirmation | null>(null);
  const [message, setMessage] = useState("");
  const [batchDone, setBatchDone] = useState(false);
  const [lastChangeId, setLastChangeId] = useState<string | null>(null);
  const undoOrder = data?.orders.find(o => o.id === lastChangeId && o.canUndo);
  const [configOpen, setConfigOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [trayInput, setTrayInput] = useState("");
  const disabled = !demo && (real.stale || !!real.busy || real.refreshing);
  const scopedOrders = useMemo(() => (data?.orders ?? []).filter(o => matchesSlot(o.timeSlot, location.slot)), [data, location.slot]);
  const production = useMemo(() => productionFor(scopedOrders, date), [scopedOrders, date]);
  const dayOrders = scopedOrders.filter(o => o.date === date);
  const undated = scopedOrders.filter(o => !o.date && o.stage !== "excluded" && o.status < 4);
  const late = scopedOrders.filter(o => o.date && o.date < today && o.stage !== "excluded" && o.status < 4);
  const visible = (filter === "undated" ? undated : filter === "late" ? late : filter === "new" ? scopedOrders.filter(o => real.newOrders.includes(o.id)) : dayOrders).filter(o =>
    (filter === "active" ? needsKitchenAttention(o) : filter === "all" ? o.stage !== "excluded" : ["undated", "late", "new"].includes(filter) || o.stage === filter) &&
    `${o.orderNum} ${o.customerName} ${o.lines.map(l => l.name).join(" ")}`.toLowerCase().includes(search.toLowerCase())).sort(compareKitchenPriority);
  const complete = data?.complete !== false && production.quantitiesComplete;
  function chooseDate(value: string) { if (validKitchenDate(value)) location.navigate({ date: value, filter: "active" }); }
  function showOrders(next: Filter) { setSearch(""); location.navigate({ filter: next, view: "orders", ...(next === "new" ? { slot: "all" as const } : {}) }); }

  async function change(order: KitchenOrder, action: string, extra: object = {}) {
    setBatchDone(false);
    if (demo) {
      setSample(previous => previous && ({ ...previous, orders: previous.orders.map(o => {
        if (o.id !== order.id) return o;
        if (action === "approve") {
          return { ...o, version: `demo-${Date.now()}`, approved: true, reasons: [], stage: "queued", canUndo: false, undoStatus: null };
        }
        if (action === "confirm") {
          const patch = extra as { date: string; timeSlot: TimeSlot | null; allowUnpaid: boolean };
          const approved = patch.allowUnpaid || (o.date === patch.date && (o.timeSlot ?? null) === patch.timeSlot && o.approved);
          const reasons = o.reasons.filter(r => r !== "Falta confirmar la fecha" && !r.startsWith("Pago pendiente"));
          if (!o.paid && !approved) reasons.unshift("Pago pendiente · necesita autorización para preparar");
          return { ...o, version: `demo-${Date.now()}`, date: patch.date, timeSlot: patch.timeSlot, confirmed: true, approved, reasons, stage: reasons.length ? "review" : "queued", canUndo: false, undoStatus: null };
        }
        const status = action === "undo" ? (o.undoStatus ?? 0) : action === "ready" ? 2 : (o.status === 2 && o.fulfillment === "pickup" ? 4 : Math.min(4, o.status + 1));
        return { ...o, version: `demo-${Date.now()}`, status: status as KitchenOrder["status"], stage: ({ 0: "queued", 1: "working", 2: "ready", 3: "transit", 4: "done" } as const)[status as 0 | 1 | 2 | 3 | 4], canUndo: action !== "undo", undoStatus: action !== "undo" ? o.status : null };
      }) }));
      setLastChangeId(["ready", "advance"].includes(action) ? order.id : null);
      setMessage("Demostración: cambio simulado. No se modificó ningún pedido real."); setConfirm(null); return;
    }
    const ok = await real.change(order, action, extra);
    if (ok) {
      setLastChangeId(["ready", "advance"].includes(action) ? order.id : null);
      setMessage(kitchenChangeMessage(order, action, extra));
      setConfirm(null);
    }
    else setMessage("No se confirmó el cambio. Revisa el aviso y el estado actualizado antes de repetirlo.");
  }
  function requestAdvance(o: KitchenOrder) {
    real.clearActionError();
    if ((o.status >= 2 && o.paymentPending) || (o.status === 3 && o.fulfillment === "delivery")) setConfirm(handoffConfirmation(o));
    else void change(o, "advance");
  }
  function reviewOrder(o: KitchenOrder, action: "confirm" | "approve") { real.clearActionError(); setConfirm(reviewConfirmation(o, date, action)); }
  async function readyMany(orders: KitchenOrder[]) {
    if (disabled || orders.some(o => !canMarkKitchenReady(o))) return false;
    if (demo) {
      setSample(previous => previous && ({ ...previous, orders: previous.orders.map(o => orders.some(selected => selected.id === o.id) ? { ...o, status: 2, stage: "ready", version: `demo-${Date.now()}`, canUndo: true, undoStatus: o.status } : o) }));
    } else if (!(await real.readyMany(orders, location.slot))) return false;
    setLastChangeId(null); setBatchDone(true);
    setMessage(`${orders.length} pedidos marcados como listos${demo ? " en la demostración" : ""}. Puedes deshacer cada cambio desde su pedido.`);
    return true;
  }
  async function configure(patch: { productId?: string; kind?: Preparation; trayCapacity?: number }) {
    if (demo) {
      setSample(d => d && ({ ...d, config: { ...d.config, ...(patch.trayCapacity !== undefined ? { trayCapacity: patch.trayCapacity } : {}), kinds: patch.productId ? { ...d.config.kinds, [patch.productId]: patch.kind! } : d.config.kinds }, products: d.products.map(p => p.id === patch.productId ? { ...p, kind: patch.kind! } : p), orders: d.orders.map(o => ({ ...o, lines: o.lines.map(l => l.productId === patch.productId ? { ...l, kind: patch.kind! } : l) })) }));
      setMessage("Configuración de demostración actualizada."); return;
    }
    if (await real.configure(patch)) setMessage("Configuración guardada.");
  }

  if (!demo && !auth.loading && auth.profile && !real.permitted) return <main className="kitchen-gate"><h1>Hub del obrador</h1><p>Necesitas una cuenta con acceso de obrador o administración.</p><Link href="/app/account">Volver a mi cuenta</Link><Link href="/demo/obrador">Ver demostración</Link></main>;
  return <main className={`kitchen ${view === "orders" ? "is-orders" : ""}`} aria-label="Hub del obrador">
    {demo && <div className="kitchen-demo">DEMOSTRACIÓN · pedidos ficticios · los botones no cambian la tienda <Link href="/app/obrador">Abrir obrador real →</Link></div>}
    <header className="kitchen-header">
      <div className="kitchen-brand"><Link href="/app" aria-label="NOT · Ver tienda"><Image src="/logo-wordmark-cream.png" alt="Not a Croissant" width={118} height={40} /></Link><div><h1>Obrador</h1><p>Producción y pedidos</p></div></div>
      <nav className="kitchen-viewbar" aria-label="Vista del obrador"><div><button aria-pressed={view === "production"} onClick={() => setView("production")}>Producción</button><button aria-pressed={view === "orders"} onClick={() => setView("orders")}>Pedidos · {dayOrders.filter(o => o.stage !== "excluded").length}</button></div></nav>
      <div className="kitchen-tools">
        <span className={`kitchen-connection ${!demo && real.stale ? "is-stale" : ""}`} role="status">{demo ? "Datos de ejemplo" : !real.online ? "Sin conexión" : real.stale ? "Actualizando conexión" : "Conectado"}{data && !demo && <small>Actualizado {new Date(data.syncedAt).toLocaleTimeString("es-US", { hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" })}</small>}</span>
        <details className="kitchen-options" onKeyDown={e => { if (e.key === "Escape") { e.currentTarget.open = false; e.currentTarget.querySelector("summary")?.focus(); } }}><summary aria-label="Opciones del obrador"><span className="kitchen-options-label">Opciones</span><Icon name="dots" size={18} /></summary><div>
        {!demo && <button onClick={real.refresh} disabled={real.refreshing}>Actualizar pedidos</button>}
        <button onClick={() => void device.toggleSound()} aria-pressed={device.sound}>{device.sound ? "Sonido activo" : "Activar sonido"}</button>
        <button onClick={device.toggleAwake} aria-pressed={device.wantAwake}>{device.awake ? "Pantalla encendida" : device.wantAwake ? "Revisar pantalla" : "Mantener pantalla"}</button>
        <button onClick={() => void device.fullscreen()} aria-label="Alternar pantalla completa"><Icon name="fullscreen" size={18} />Pantalla completa</button>
          <button onClick={e => { const menu = e.currentTarget.closest("details"); if (menu) menu.open = false; window.print(); }}>Imprimir</button>
          {data?.role === "admin" && <button onClick={() => { setConfigOpen(v => !v); setTrayInput(String(data.config.trayCapacity || "")); }} aria-expanded={configOpen}>Configurar producción</button>}
          <button onClick={() => setHelp(v => !v)} aria-expanded={help}>Ayuda del obrador</button>
          {data?.role === "admin" && <Link className="kitchen-panel-mobile" href="/app/admin"><Icon name="arrowRight" size={16} />Abrir panel</Link>}
        </div></details>
        {data?.role === "admin" && <Link href="/app/admin">Panel ↗</Link>}
      </div>
    </header>
    {(real.error && !demo) && <div className="kitchen-warning" role="alert">{real.error} <button onClick={real.refresh}>Reintentar</button></div>}
    {!demo && real.actionError && <div className="kitchen-warning" role="alert">{real.actionError}<button onClick={real.clearActionError}>Entendido</button></div>}
    {!production.quantitiesComplete && <div className="kitchen-warning" role="alert">Hay pedidos confirmados con cantidades o productos por revisar. Los totales están ocultos hasta corregirlos.<button onClick={() => showOrders("all")}>Revisar pedidos</button></div>}
    {!production.forecastQuantitiesComplete && <div className="kitchen-warning" role="alert">Hay cantidades o productos pendientes de clasificar en los pedidos por revisar. El total previsto se mostrará cuando estén corregidos.<button onClick={() => showOrders("review")}>Revisar pedidos</button></div>}
    {!demo && data && real.stale && <div className="kitchen-warning" role="alert">Estos datos pueden estar desactualizados. Los cambios están pausados hasta recuperar la conexión.</div>}
    {device.deviceMessage && <div className="kitchen-warning" role="status">{device.deviceMessage}<button onClick={device.clearMessage}>Entendido</button></div>}
    {data?.complete === false && <div className="kitchen-warning" role="alert">Hay más pedidos de los que puede mostrar esta vista. Los totales están ocultos para evitar una producción incompleta. Revisa el panel.</div>}
    {!demo && real.newOrders.length > 0 && <div className="kitchen-new" role="status"><strong>{real.newOrders.length} pedido{real.newOrders.length > 1 ? "s" : ""} nuevo{real.newOrders.length > 1 ? "s" : ""} o confirmado{real.newOrders.length > 1 ? "s" : ""}</strong><button onClick={() => showOrders("new")}>Ver avisos</button><button onClick={() => { real.acknowledge(); if (filter === "new") setFilter("all"); }}>Revisado · silenciar</button></div>}
    {message && <div className="kitchen-message" role="status">{message}{batchDone && <button onClick={() => showOrders("ready")}>Ver listos y deshacer</button>}{undoOrder && <button disabled={disabled} onClick={() => void change(undoOrder, "undo")}>Deshacer · {undoOrder.orderNum}</button>}<button onClick={() => setMessage("")} aria-label="Cerrar aviso">×</button></div>}
    {help && <section className="kitchen-help"><h2>Cómo usar el obrador</h2><p>Elige el día de entrega. El resumen cuenta piezas reales: una docena son 12 y media docena son 6. Las rellenas ya están incluidas en el total de horno.</p><p>La lista muestra todos los productos previstos para el día, incluidos los pedidos que esperan confirmación. La columna “Por revisar” indica las unidades sin fecha confirmada o sin pago. Administración puede autorizar su preparación sin marcar el pago como cobrado. Los pedidos de prueba, cancelados y reembolsados se excluyen.</p><p>Confirma la fecha y la franja. Si falta el pago, puedes esperar a cobrar o elegir “Autorizar preparación”. Cuando el pedido esté preparado y empaquetado, toca “Marcar listo”. Se avisará al cliente. En Más opciones puedes registrar el inicio de preparación si te resulta útil; es opcional. Seleccionar pedidos permite marcar como listos varios pedidos preparados en una tanda. Por atender muestra los pendientes; los entregados tienen su propio filtro y siguen contando en producción. Los pedidos listos y entregados siguen en el total previsto y en el confirmado del día. Los congelados se apartan y empaquetan: no se suman al horno.</p><p>En Opciones puedes activar el sonido, mantener la pantalla encendida e imprimir. Mantén esta pantalla visible. Los avisos se repiten cada 20 segundos hasta revisarlos. Si se pierde la conexión, el hub conserva la última lectura y pausa los cambios.</p><p>Para instalarlo en la tablet: abre este hub en Chrome y usa su menú → Añadir a la pantalla de inicio o Instalar aplicación. Al abrirlo seguirá pidiendo una cuenta autorizada.</p><Link href="/demo/obrador">Practicar con pedidos ficticios →</Link></section>}
    <section className="kitchen-datebar" aria-label="Día de producción">
      <div className="kitchen-date-picker"><button onClick={() => chooseDate(masDias(date, -1))} disabled={!date} aria-label="Día anterior"><Icon name="arrowLeft" size={18} /></button><label>Fecha de entrega · Nueva York<input type="date" aria-label="Fecha de producción" value={date} onChange={e => chooseDate(e.target.value)} /></label><button onClick={() => chooseDate(masDias(date, 1))} disabled={!date} aria-label="Día siguiente"><Icon name="arrowRight" size={18} /></button></div>
      <div className="kitchen-quickdates"><button aria-pressed={date === today} onClick={() => location.navigate({ date: "", filter: "active" })}>Hoy</button><button aria-pressed={date === (today && masDias(today, 1))} onClick={() => chooseDate(masDias(today, 1))}>Mañana</button>{today && [2, 3].map(n => <button key={n} onClick={() => chooseDate(masDias(today, n))} aria-pressed={date === masDias(today, n)}>{shortDate(masDias(today, n))}</button>)}</div>
      {view === "orders" && <nav className="kitchen-slots" aria-label="Franja de producción">{(['all', 'morning', 'midday', 'unassigned'] as SlotFilter[]).map(slot => { const count = (data?.orders ?? []).filter(o => o.date === date && o.stage !== 'excluded' && matchesSlot(o.timeSlot, slot)).length; return <button key={slot} aria-pressed={location.slot === slot} onClick={() => { setSearch(''); location.navigate({ slot }); }}>{slot === 'all' ? 'Todo el día' : slot === 'morning' ? 'Mañana' : slot === 'midday' ? 'Mediodía' : 'Sin franja'}<small>{count} {count === 1 ? 'pedido' : 'pedidos'}</small></button>; })}</nav>}
      {!demo && view === "production" && <button disabled={real.refreshing} onClick={real.refresh}>{real.refreshing ? "Actualizando…" : "Actualizar"}</button>}
    </section>
    {!data || data.date !== date ? <div className="kitchen-empty" role="status"><h2>Cargando producción…</h2><p>Comprobando pedidos y disponibilidad.</p></div> : <>

      {view === "production" && <nav className="kitchen-slots" aria-label="Franja de producción">{(['all', 'morning', 'midday', 'unassigned'] as SlotFilter[]).map(slot => { const count = (data?.orders ?? []).filter(o => o.date === date && o.stage !== 'excluded' && matchesSlot(o.timeSlot, slot)).length; return <button key={slot} aria-pressed={location.slot === slot} onClick={() => { setSearch(''); location.navigate({ slot }); }}>{slot === 'all' ? 'Todo el día' : timeSlotLabel(slot)}<small>{count} {count === 1 ? 'pedido' : 'pedidos'}</small></button>; })}</nav>}
      {view === "production" ? <ProductionSummary production={production} complete={complete} scope={location.slot === 'all' ? 'day' : 'slot'} /> : <OrdersOverview production={production} complete={complete} onReview={() => showOrders("review")} />}
      {view === "production" && <div className="kitchen-reviewbar"><button onClick={() => showOrders("review")}><b>{production.review.length}</b> por revisar para este día <span>{production.forecastQuantitiesComplete ? production.forecastBake : "—"} u de horno · {production.forecastQuantitiesComplete ? production.forecastFrozen : "—"} u congeladas, incluidas en lo previsto</span></button>{undated.length > 0 && <button onClick={() => showOrders("undated")}>{undated.length} sin fecha</button>}{late.length > 0 && <button onClick={() => showOrders("late")}>{late.length} de días anteriores</button>}</div>}

      {configOpen && data.role === "admin" && <section className="kitchen-config"><h2>Configurar producción</h2><p>Clasifica cada producto para contar correctamente horno y congelados. Los productos nuevos quedan pendientes hasta clasificarlos.</p><div className="kitchen-config-products">{[...data.products, ...data.orders.flatMap(o => o.lines).filter(l => !data.products.some(p => p.id === l.productId)).filter((l, i, a) => a.findIndex(x => x.productId === l.productId) === i).map(l => ({ id: l.productId, name: l.name, kind: l.kind }))].map(p => <label key={p.id}>{p.name}<select aria-label={`Preparación de ${p.name}`} value={p.kind} disabled={disabled} onChange={e => void configure({ productId: p.id, kind: e.target.value as Preparation })}>{Object.entries(PREPARATION_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>)}</div><form onSubmit={e => { e.preventDefault(); void configure({ trayCapacity: Number(trayInput) || 0 }); }}><label>Medialunas por bandeja<input aria-label="Unidades por bandeja" type="number" min="0" max="100" value={trayInput} placeholder="Sin estimación" onChange={e => setTrayInput(e.target.value)} /></label><button disabled={disabled}>Guardar bandeja</button></form><p>Es una estimación por cantidad. Comprueba el espacio de cada variedad; deja 0 para ocultarla.</p></section>}
      {view === "production" ? <section className="kitchen-production"><div className="kitchen-sectiontitle"><div><h2>Lista de producción</h2><p>{shortDate(date)} · {location.slot === "all" ? "Todo el día" : timeSlotLabel(location.slot)} · cantidades previstas en unidades</p></div>{data.config.trayCapacity > 0 && complete && <p className="kitchen-trays"><b>{Math.ceil((production.bakePending + production.rows.filter(r => r.kind === "bake").reduce((n, r) => n + r.working, 0)) / data.config.trayCapacity)}</b> bandejas estimadas aún en producción<br/><small>Referencia: {data.config.trayCapacity} u por bandeja</small></p>}</div>
        {data.complete && production.plannedRows.length > 0 ? <ProductionTable rows={production.plannedRows} /> : <div className="kitchen-empty"><h3>{data.complete ? "No hay pedidos previstos para esta fecha y franja" : "Totales no disponibles"}</h3><p>{data.complete ? "Aquí aparecerán sus productos, aunque la fecha o el pago sigan pendientes de revisión." : "Espera a que se carguen todos los pedidos antes de usar las cantidades."}</p></div>}
        <p className="kitchen-footnote">Total previsto = por revisar + por preparar confirmadas + en preparación + listo / entregado. Las unidades por revisar ayudan a planificar; necesitan confirmación antes de prepararse.</p>
      </section> : <section className="kitchen-orders"><div className="kitchen-filters" aria-label="Filtrar pedidos">{FILTERS.map(f => <button key={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label} <span>{dayOrders.filter(o => f.id === "active" ? needsKitchenAttention(o) : f.id === "all" ? o.stage !== "excluded" : o.stage === f.id).length}</span></button>)}<select aria-label="Más estados de pedidos" value={MORE_FILTERS.some(f => f.id === filter) ? filter : ""} onChange={e => setFilter(e.target.value as Filter)}><option value="" disabled>Más estados</option>{MORE_FILTERS.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select></div><OrderList key={`${date}|${location.slot}|${filter}|${search}`} toolbar={<div className="kitchen-work-tools"><h2>{filter === "undated" ? "Pedidos sin fecha" : filter === "late" ? "Pendientes de días anteriores" : filter === "new" ? "Pedidos nuevos · todas las fechas" : "Pedidos del día"}</h2>{undated.length > 0 && <button onClick={() => showOrders("undated")}>{undated.length} sin fecha</button>}{late.length > 0 && <button onClick={() => showOrders("late")}>{late.length} anteriores</button>}<input type="search" aria-label="Buscar pedido en el obrador" placeholder="Nº, cliente o producto" value={search} onChange={e => setSearch(e.target.value)} /></div>} orders={visible} date={date} disabled={disabled} admin={data.role === "admin"} onReady={o => void change(o, "ready")} onAdvance={requestAdvance} onUndo={o => void change(o, "undo")} onReview={reviewOrder} onReadyMany={readyMany} />{visible.length === 0 && <div className="kitchen-empty"><h3>No hay pedidos en esta vista</h3><p>Prueba otra fecha o estado.</p></div>}</section>}
    </>}
    {confirm && <Confirmation value={confirm} busy={!demo && !!real.busy} blocked={!demo && (real.stale || real.refreshing)} error={demo ? undefined : real.actionError} onClose={() => setConfirm(null)} onConfirm={patch => void change(confirm.order, confirm.action, { ...confirm.extra, ...patch })} />}
  </main>;
}

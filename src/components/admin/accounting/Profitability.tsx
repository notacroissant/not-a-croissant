"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { ledgerToday, moneyCents, type AccountingData } from "@/lib/accounting";
import { invoiceCostSources, purchaseCostsComplete, type IngredientData } from "@/lib/ingredientCosts";
import { presentationCost, type PackagingData } from "@/lib/packagingCosts";
import { productCosts, type CostProfile, type TierCost } from "@/lib/productCosts";
import ProductCostPanel from "./ProductCostPanel";
import { estimateMargins, periodEstimate, monthlyResult, monthRange, outstandingOrders, salesMix } from "@/lib/profitability";
import { newYorkDateTime } from "@/lib/paymentDate";
import type { Order } from "@/lib/types";
import styles from "./Profitability.module.css";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (value: number | null) => value === null ? "—" : usd.format(value / 100);
const percent = (value: number | null, base: number) => value === null || base <= 0 ? "—" : (100 * value / base).toFixed(1) + "%";
const shortDate = (day: string) => day.slice(5).split("-").reverse().join("/");
const monthName = (month: string) => new Date(month + "-01T12:00:00Z").toLocaleDateString("es", { month: "long", year: "numeric", timeZone: "UTC" });

function readAmount(value: string) {
  if (!/^\d+([.,]\d{1,2})?$/.test(value.trim())) return null;
  return moneyCents(value.replace(",", "."));
}

function Amount({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  const invalid = !!value && readAmount(value) === null;
  return <label>{label}
    <input inputMode="decimal" placeholder="USD" value={value} aria-invalid={invalid} onChange={event => change(event.target.value)} />
    {invalid && <small>Usa un importe positivo o cero, con hasta dos decimales.</small>}
  </label>;
}

interface Props { orders: Order[]; partial: boolean; onExpenses: () => void; onCosts: () => void; onOpenPayment?: (id: string) => void }
interface Sources { ledger: AccountingData; ingredients: IngredientData | null; packaging: PackagingData | null }

export default function Profitability(props: Props) {
  const { user } = useAuth();
  const [sources, setSources] = useState<Sources | null>(null);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    async function load(token: string) {
      async function get<T,>(path: string): Promise<T> {
        const response = await fetch("/api/admin/accounting" + path, {
          headers: { Authorization: "Bearer " + token }, signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error("Lectura incompleta");
        return response.json();
      }
      const [ledger, ingredients, packaging] = await Promise.all([
        get<AccountingData>(""), get<IngredientData>("/ingredients").catch(() => null),
        get<PackagingData>("/packaging").catch(() => null),
      ]);
      if (!controller.signal.aborted) setSources({ ledger, ingredients, packaging });
    }
    void user.getIdToken().then(load).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [user, retry]);
  function refresh() { setError(false); setSources(null); setRetry(n => n + 1); }
  if (error) return <div role="alert">No pudimos leer el libro contable. <button className="btn" onClick={refresh}>Reintentar</button></div>;
  if (!sources) return <p role="status">Consultando el libro y los costos…</p>;
  async function save(profile: CostProfile) {
    if (!user) throw new Error("Inicia sesión para guardar.");
    const response = await fetch("/api/admin/accounting/ingredients", {
      method: "POST", headers: { Authorization: "Bearer " + await user.getIdToken(), "Content-Type": "application/json" },
      body: JSON.stringify({ action: "profitSettings", ...profile }),
    });
    const data = await response.json();
    if (!response.ok || !data.version) throw new Error(data.error || "No se pudieron guardar los costos.");
    return data.version as number;
  }
  return <ProfitReport {...props} sources={sources} save={save} />;
}

export function ProfitReport({ sources, orders, partial, onExpenses, onCosts, onOpenPayment, save }: Props & { sources: Sources; save?: (draft: CostProfile) => Promise<number> }) {
  const { ledger, ingredients, packaging } = sources;
  const today = ledgerToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [manual, setManual] = useState<Record<string, string>>({});
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState(ingredients?.profile);
  const [additional, setAdditional] = useState("");
  const [shipping, setShipping] = useState("");
  const [fixed, setFixed] = useState("");
  const [minimum, setMinimum] = useState("");
  const range = useMemo(() => monthRange(month, today), [month, today]);
  const { current, previous } = useMemo(() => monthlyResult(ledger, range), [ledger, range]);
  const pendingIssues = current.blocking.filter(issue => !issue.reviewedAt);
  const mix = useMemo(() => salesMix(orders, range.from, range.to), [orders, range]);
  const pending = useMemo(() => outstandingOrders(orders), [orders]);
  const available = ingredients?.complete && packaging?.complete && purchaseCostsComplete(ledger);
  const options = useMemo(() => {
    if (!available || !ingredients || !packaging) return [];
    const invoices = invoiceCostSources(ledger);
    return packaging.presentations.map(p => {
      const result = presentationCost(p, packaging, ingredients.recipes ?? [], ingredients.ingredients, ingredients.links, invoices, true);
      return { id: p.id, name: p.name, pieces: p.pieces, unit: result.unitCents, food: result.foodCents, box: result.packagingCents };
    });
  }, [available, ingredients, packaging, ledger]);
  const bases = options.filter(o => o.pieces === 12);
  const model = profile && productCosts(profile.values, bases.find(b => b.id === profile.base));
  const costs = new Map<string, TierCost | number | null>(mix.products.map(p => {
    const choice = selection[p.id];
    if (!choice && model?.costs.has(p.id)) return [p.id, model.costs.get(p.id)!] as const;
    return [p.id, choice && choice !== "_manual"
      ? options.find(o => o.id === choice)?.unit ?? null : readAmount(manual[p.id] ?? "")] as const;
  }));
  const delivery = profile ? profile.values.delivery === null ? null : Math.round(profile.values.delivery * 100) : readAmount(shipping);
  const monthly = profile ? profile.values.monthly === null ? null : Math.round(profile.values.monthly * 100) : readAmount(fixed);
  const estimate = estimateMargins(mix, costs, delivery, monthly, partial);
  const period = periodEstimate(estimate, current, delivery, readAmount(additional), partial || !!mix.excluded);
  const count = estimate.channels.reduce((sum, group) => sum + group.count, 0);
  const samplePartial = partial || mix.undated > 0 || mix.excluded > 0;
  const threshold = readAmount(minimum);
  const invalidMinimum = !!minimum && (threshold === null || threshold > 10000);
  const missing = estimate.products.filter(p => p.margin === null).length;
  const needsReview = (margin: number | null, gross: number) => margin !== null &&
    (margin <= 0 || (!invalidMinimum && threshold !== null && margin * 10000 < gross * threshold));
  const delta = current.result !== null && previous.result !== null ? current.result - previous.result : null;
  const months = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(today.slice(0, 7) + "-01T12:00:00Z");
    date.setUTCMonth(date.getUTCMonth() - i);
    return date.toISOString().slice(0, 7);
  });
  return <section className={styles.panel} aria-label="Rentabilidad">
    <header className={styles.head}>
      <div><small>LIBRO CONTABLE · USD</small><h2>Rentabilidad</h2></div>
      <select aria-label="Mes del informe" value={month} onChange={event => { setMonth(event.target.value); setAdditional(""); }}>
        {months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}
      </select>
    </header>
    {!current.partial && !current.activity && <p role="status">{count
      ? "Hay pedidos cobrados sin movimientos de ingresos o gastos en el libro. Revisa la sincronización en Gastos."
      : "Sin ingresos ni gastos registrados en el libro durante este período."}</p>}
    <div className={styles.summary}>
      <div className={styles.balance}>
        <span>{current.recordedDifference !== null ? "Diferencia provisional" : "Resultado estimado"} · {shortDate(range.from)} al {shortDate(range.to)}</span>
        <strong>{current.recordedDifference !== null ? money(current.recordedDifference) : current.partial ? "Pendiente" : money(current.result)}</strong>
        {current.partial ? <span>{current.recordedDifference !== null ? "Ingresos menos gastos registrados. Ganancia pendiente de verificar." : "Falta verificar el libro."}</span> : delta !== null ? <span>{delta > 0 ? "+" : ""}{money(delta)} frente al {shortDate(range.previousFrom)} – {shortDate(range.previousTo)}</span>
          : <span>Sin comparación completa</span>}
      </div>
      <div className={styles.figures}>
      <dl>
        <div><dt>{current.partial ? "Ingresos registrados · parcial" : "Ingresos"}</dt><dd>{money(current.activity ? current.income : null)}</dd></div>
        <div><dt>{current.partial ? "Gastos registrados · parcial" : "Gastos"}</dt><dd>{money(current.activity ? current.expenses : null)}</dd></div>
        {current.result !== null && <div><dt>Margen estimado</dt><dd>{percent(current.result, current.income)}</dd></div>}
      </dl>
      {current.feesOnly && <p className={styles.costNote}>Solo hay comisiones registradas. Revisa si faltan ingredientes, envases u otros gastos.</p>}
      </div>
    </div>
    <p>Última sincronización en Nueva York · {ledger.config.lastSyncAt ? newYorkDateTime(ledger.config.lastSyncAt).replace("T", " ") : "Pendiente"}</p>
    <div className={styles.channels}>
      <section className={styles.receipts} aria-label="Cobros de pedidos">
        <b>Cobrado en pedidos</b>
        <strong>{count ? money(estimate.net) : samplePartial ? "—" : money(0)}</strong>
        <p>{count} {count === 1 ? "pedido cobrado" : "pedidos cobrados"}{samplePartial ? " · parcial" : ""} · {shortDate(range.from)} al {shortDate(range.to)}</p>
        <p>Antes de comisiones y gastos. No se suma al libro.</p>
        {partial && <p>Solo pedidos cargados.</p>}
        {mix.undated > 0 && <p>Sin fecha de cobro en el historial · {mix.undated}</p>}
        {mix.excluded > 0 && <p>Sin modalidad en el período · {mix.excluded}</p>}
      </section>
      <details className={styles.receipts} aria-label="Saldo de pedidos">
        <summary>
          <b>Por cobrar ahora</b>
          <strong>{partial && !pending.rows.length ? "—" : money(pending.total)}</strong>
          <span>{pending.rows.length} {pending.rows.length === 1 ? "pedido" : "pedidos"} · Todas las fechas{partial ? " · parcial" : ""}</span>
        </summary>
        <p>Entregados ({pending.deliveredCount}) · {money(pending.deliveredTotal)}</p>
        <p>Sin entregar ({pending.rows.length - pending.deliveredCount}) · {money(pending.total - pending.deliveredTotal)}</p>
        {pending.rows.map(row => <div className={styles.pending} key={row.id}>
          <div><b>{row.customer}</b><p>{row.number} · {row.delivered ? "Entregado" : "Sin entregar"}</p></div>
          {onOpenPayment ? <button className="btn" aria-label={"Ver saldo de " + row.number} onClick={() => onOpenPayment(row.id)}>{money(row.dueCents)}</button> : <b>{money(row.dueCents)}</b>}
        </div>)}
      </details>
    </div>
    {profile && model && <>
      {count > 0 && <section className={styles.card} aria-label="Estimación de pedidos">
        <div className={styles.line}><h3>Lo que queda de los cobros</h3><b>{period.remaining === null ? "Pendiente" : money(period.remaining)}</b></div>
        <p>Estimación {samplePartial || current.partial || !period.matched ? "provisional " : ""}del {shortDate(range.from)} al {shortDate(range.to)} · {estimate.products.reduce((s, p) => s + p.units, 0)} piezas</p>
        <dl className={styles.tiers}>
          <div><dt>Cobrado</dt><dd>{money(estimate.net)}</dd></div>
          <div><dt>Costo de lo vendido con envases</dt><dd>{money(estimate.materials)}</dd></div>
          <div><dt>Comisiones · {period.bookFees ? "libro" : "pedidos (est.)"}</dt><dd>{money(period.fees)}</dd></div>
          <div><dt>Reparto · {period.bookDelivery ? "libro" : period.deliveries + " envíos"}</dt><dd>{money(period.shipping)}</dd></div>
          {period.matched && <div><dt>Otros gastos del libro</dt><dd>{money(period.other)}</dd></div>}
        </dl>
        {!period.matched && <p className={styles.costNote}>No se incorporan gastos del libro porque falta verificar los cobros del período.</p>}
        <Amount label="Gastos fijos y otros aún sin descontar · USD del período" value={additional} change={setAdditional} />
        <p>Solo para esta simulación. Escribe 0 si no falta ningún gasto. Excluye el trabajo propio. Las compras de ingredientes y envases ya se cuentan por pieza.</p>
        {period.remaining === null && <p className={styles.costNote}>Falta completar {[
          estimate.materials === null && "costos de productos", period.fees === null && "comisiones", period.shipping === null && "reparto",
          readAmount(additional) === null && "gastos del período",
        ].filter(Boolean).join(", ")}.</p>}
      </section>}
      <ProductCostPanel profile={profile} change={setProfile} bases={bases} model={model} save={save} deliveries={period.deliveries} month={month} />
    </>}
    {current.partial && !current.reasons.length && !pendingIssues.length && <p className={styles.costNote}>Resultado provisional hasta conciliar el libro.</p>}
    {current.partial && (current.reasons.length > 0 || pendingIssues.length > 0) && <div className={styles.warning}>
      <div role="status">
        <strong>Resultado pendiente de verificar</strong>
        {current.reasons.map(reason => <p key={reason}>{reason}</p>)}
        {pendingIssues.length > 0 && <p>Los avisos son del historial contable. No indican pagos pendientes de clientes.</p>}
      </div>
      {pendingIssues.length > 0 && <details>
        <summary>Revisar avisos del libro ({pendingIssues.length})</summary>
        <ul>{pendingIssues.map(issue => <li key={issue.id}>{issue.message}
          {issue.orderId && onOpenPayment && orders.some(order => order.id === issue.orderId) &&
            <button className="btn" onClick={() => onOpenPayment(issue.orderId!)}>{issue.sourceKey?.startsWith("refund") || orders.find(o => o.id === issue.orderId)?.cancelledAt ? "Ver pedido" : "Revisar cobro"}</button>}
        </li>)}</ul>
      </details>}
      {!!ledger.config.lastSyncAt && <p>Para actualizar el libro, abre Gastos → Herramientas contables → Abrir libro y cuentas → Actualizar cobros.</p>}
      <button className="btn" onClick={onExpenses}>Abrir Gastos</button>
    </div>}
    {mix.undated > 0 && onOpenPayment && <details className={styles.card}>
      <summary>Pagos del historial sin fecha ({mix.undated})</summary>
      <p>Estos pedidos ya figuran pagados. Falta saber en qué mes incluirlos. El libro también revisa pedidos cancelados.</p>
      {mix.undatedOrders.map(order => <div className={styles.line} key={order.id}>
        <b>{order.orderNum}</b>
        <button className="btn" onClick={() => onOpenPayment(order.id)}>Revisar cobro</button>
      </div>)}
    </details>}
    <details className={styles.card}>
      <summary>Desglose y comparación mensual</summary>
      <p>Ingresos menos gastos registrados, con ajustes y comisiones del libro. Las compras se cuentan al registrarlas. El resultado depende de que hayas cargado todos los movimientos.</p>
      {previous.result !== null && <p>Del {shortDate(range.previousFrom)} al {shortDate(range.previousTo)} · Ingresos {money(previous.income)} · Gastos {money(previous.expenses)} · Resultado {money(previous.result)}</p>}
      {current.categories.map(row => <div className={styles.line} key={row.id}><span>{row.name}</span><b>{money(row.movement)}</b></div>)}
      <button className="btn" onClick={onExpenses}>Ver gastos y libro</button>
    </details>

    <div className={styles.head}>
      <div><small>SIMULADOR · PEDIDOS COBRADOS</small><h3>Margen por producto</h3></div>
      <button className="btn" onClick={onCosts}>Recetas y costos</button>
    </div>
    {profile ? <p>Se aplican los costos actuales por variedad y tarifa. Cambiar la presentación o escribir un costo manual sustituye ambas tarifas solo en esta simulación.</p> : <p>Usa el costo actual de una presentación o escribe el costo por pieza con envase. Se aplica a las unidades vendidas y regaladas. Los valores se borran al salir y no cambian el libro.</p>}
    {samplePartial && <p className={styles.warning} role="status">Muestra parcial. El punto de equilibrio requiere el historial completo con fechas de cobro y modalidades verificadas.</p>}
    {!mix.products.length && <p>Sin productos de pedidos cobrados disponibles para este período.</p>}
    {mix.products.length > 0 && <>
      {!available && <p className={styles.warning}>Costos de recetas o envases incompletos. Puedes introducir importes manuales.</p>}
      <div className={styles.card}>
        <div className={styles.line}>
          <div><b>Revisión de márgenes</b><p>{missing ? `Productos sin costo · ${missing}` : "Todos los productos tienen costo."}</p></div>
          <label>Margen mínimo (%) · opcional
            <input inputMode="decimal" placeholder="0" value={minimum} aria-invalid={invalidMinimum} onChange={event => setMinimum(event.target.value)} />
            {invalidMinimum && <small>Usa un porcentaje de 0 a 100.</small>}
          </label>
        </div>
        {estimate.products.map(p => <div key={p.id} className={styles.product}>
          <div><b>{p.name}</b><p>{p.units} uds. · {money(p.gross)}</p></div>
          <div>{(options.length > 0 || model?.costs.has(p.id)) && <label>Presentación de {p.name}
            <select value={selection[p.id] ?? ""} onChange={event => setSelection({ ...selection, [p.id]: event.target.value })}>
              {model?.costs.has(p.id) ? <><option value="">Automático por tarifa</option><option value="_manual">Costo manual</option></> : <option value="">Costo manual</option>}
              {options.map(o => <option key={o.id} value={o.id} disabled={o.unit === null}>{o.name} · {o.pieces} uds. · {o.unit === null ? "Incompleto" : money(o.unit) + "/ud."}</option>)}
            </select></label>}
            {(selection[p.id] === "_manual" || (!selection[p.id] && !model?.costs.has(p.id))) && <Amount label={"USD por unidad de " + p.name} value={manual[p.id] ?? ""} change={v => setManual({ ...manual, [p.id]: v })} />}
          </div>
          <div className={styles.margin}><b>{p.margin === null ? "Falta costo" : money(p.margin)}</b><p>{percent(p.margin, p.gross)}</p>
            {p.margin !== null && needsReview(p.margin, p.gross) && <span className={styles.flag}>{p.gross === 0 ? "Sin venta directa" : p.margin <= 0 ? "Sin margen positivo" : "Bajo el mínimo"}</span>}
          </div>
          <dl className={styles.tiers} aria-label={"Margen por tarifa de " + p.name}>
            {p.tiers.map(t => <div key={t.name}>
              <dt>{t.name} · {t.units} uds. · {money(t.gross)}</dt>
              <dd>{t.margin === null ? "Falta costo" : money(t.margin) + " · " + percent(t.margin, t.gross)}
                {needsReview(t.margin, t.gross) && <span className={styles.flag}>{t.gross === 0 ? "Sin venta directa" : t.margin! <= 0 ? "Sin margen positivo" : "Bajo el mínimo"}</span>}
              </dd>
            </div>)}
          </dl>
        </div>)}
        <p>Margen sobre las líneas de producto antes de descuentos del pedido, devoluciones, comisiones y reparto. Las presentaciones prorratean el costo entre sus piezas.</p>
      </div>
      <h3>Delivery y pickup</h3>
      <p>Pedidos pagados según su fecha de cobro en Nueva York. Excluye cancelados y reembolsados por completo. Incluye propinas, descuentos, envío cobrado y devoluciones parciales.</p>
      {[estimate.channels, estimate.customers].map((rows, index) => <section key={rows[0].name} className={styles.comparison}>
        {index === 1 && <>
          <h3>Mayoristas y particulares</h3>
          <p>Los mismos pedidos agrupados por la tarifa guardada al vender. Los pedidos sin marca mayorista se incluyen en particulares. El costo de reparto solo se aplica a los envíos.</p>
        </>}
        <div className={styles.channels}>
        {rows.map(row => <div key={row.name} className={styles.card}>
          <div className={styles.line}><b>{row.name}</b><span>{row.count} {row.count === 1 ? "pedido" : "pedidos"}</span></div>
          {row.count > 0 ? <>
            <div className={styles.line}><span>Cobrado</span><b>{money(row.net)}</b></div>
            <div className={styles.line}><span>Comisiones{row.estimated > 0 && " (est.)"}</span><b>{row.incomplete || row.feeUnknown ? "—" : money(row.fees)}</b></div>
            <div className={styles.line}><span>Productos y envases</span><b>{money(row.materials ?? null)}</b></div>
            {profile && row.deliveries > 0 && <div className={styles.line}><span>Reparto (est.)</span><b>{money(delivery === null ? null : delivery * row.deliveries)}</b></div>}
            {!profile && row.name === "Delivery" && <Amount label="Costo de reparto por pedido (USD)" value={shipping} change={setShipping} />}
            <div className={styles.line}><span>Contribución</span><b>{money(row.contribution)} · {percent(row.contribution, row.net)}</b></div>
            {row.contribution === null && <p>{row.incomplete || row.feeUnknown ? "Revisa las líneas y comisiones de los pedidos." : "Completa los costos para calcularla."}</p>}
          </> : <p>Sin pedidos en este período.</p>}
        </div>)}
        </div>
      </section>)}
      <div className={styles.card}>
        <h3>Punto de equilibrio mensual</h3>
        <p>La contribución descuenta materiales, comisiones y reparto. Introduce solo los gastos fijos mensuales, como el alquiler. Evita repetir esos costos variables.</p>
        {profile ? <p>Gastos fijos mensuales · {money(monthly)}. Puedes cambiarlos en Editar costos y rendimientos.</p> : <Amount label="Gastos fijos mensuales (USD)" value={fixed} change={setFixed} />}
        <div className={styles.line} aria-live="polite"><b>Cobros necesarios al mes</b><b>{money(estimate.target)}</b></div>
        <p>{estimate.contribution === null ? "Se necesitan pedidos completos, con fecha y costos." :
          estimate.contribution <= 0 ? "Con esta mezcla, los cobros no cubren los costos variables." :
          "Gastos fijos divididos por el margen de contribución de esta mezcla de ventas (" + percent(estimate.contribution, estimate.net) + ")."}</p>
      </div>
    </>}
  </section>;
}

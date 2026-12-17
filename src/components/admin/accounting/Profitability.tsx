"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { ledgerToday, moneyCents, type AccountingData } from "@/lib/accounting";
import { invoiceCostSources, purchaseCostsComplete, type IngredientData } from "@/lib/ingredientCosts";
import { presentationCost, type PackagingData } from "@/lib/packagingCosts";
import { estimateMargins, monthlyResult, monthRange, salesMix } from "@/lib/profitability";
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

interface Props { orders: Order[]; partial: boolean; onExpenses: () => void; onCosts: () => void }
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
  return <ProfitReport {...props} sources={sources} />;
}

export function ProfitReport({ sources, orders, partial, onExpenses, onCosts }: Props & { sources: Sources }) {
  const { ledger, ingredients, packaging } = sources;
  const today = ledgerToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [manual, setManual] = useState<Record<string, string>>({});
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [shipping, setShipping] = useState("");
  const [fixed, setFixed] = useState("");
  const range = useMemo(() => monthRange(month, today), [month, today]);
  const { current, previous } = useMemo(() => monthlyResult(ledger, range), [ledger, range]);
  const mix = useMemo(() => salesMix(orders, range.from, range.to), [orders, range]);
  const available = ingredients?.complete && packaging?.complete && purchaseCostsComplete(ledger);
  const options = useMemo(() => {
    if (!available || !ingredients || !packaging) return [];
    const invoices = invoiceCostSources(ledger);
    return packaging.presentations.map(p => ({
      id: p.id, name: p.name, pieces: p.pieces,
      unit: presentationCost(p, packaging, ingredients.recipes ?? [], ingredients.ingredients, ingredients.links, invoices, true).unitCents,
    }));
  }, [available, ingredients, packaging, ledger]);
  const costs = new Map(mix.products.map(p => [p.id, selection[p.id]
    ? options.find(o => o.id === selection[p.id])?.unit ?? null : readAmount(manual[p.id] ?? "")]));
  const estimate = estimateMargins(mix, costs, readAmount(shipping), readAmount(fixed), partial);
  const delta = current.result !== null && previous.result !== null ? current.result - previous.result : null;
  const months = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(today.slice(0, 7) + "-01T12:00:00Z");
    date.setUTCMonth(date.getUTCMonth() - i);
    return date.toISOString().slice(0, 7);
  });
  return <section className={styles.panel} aria-label="Rentabilidad">
    <header className={styles.head}>
      <div><small>LIBRO CONTABLE · USD</small><h2>Rentabilidad</h2></div>
      <select aria-label="Mes del informe" value={month} onChange={event => setMonth(event.target.value)}>
        {months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}
      </select>
    </header>
    {current.partial && <p role="status" className={styles.warning}>Libro incompleto para este período. Revisa la fecha de inicio, la sincronización y los avisos en Gastos. El resultado queda pendiente.</p>}
    {!current.activity && <p role="status">Sin ingresos ni gastos registrados en este período.</p>}
    <div className={styles.summary}>
      <div className={styles.balance}>
        <span>Resultado estimado · {shortDate(range.from)} al {shortDate(range.to)}</span>
        <strong>{money(current.result)}</strong>
        {delta !== null ? <span>{delta > 0 ? "+" : ""}{money(delta)} frente al {shortDate(range.previousFrom)} – {shortDate(range.previousTo)}</span>
          : <span>Sin comparación completa</span>}
      </div>
      <dl>
        <div><dt>Ingresos</dt><dd>{money(current.activity ? current.income : null)}</dd></div>
        <div><dt>Gastos</dt><dd>{money(current.activity ? current.expenses : null)}</dd></div>
        <div><dt>Margen estimado</dt><dd>{percent(current.result, current.income)}</dd></div>
      </dl>
    </div>
    <p>Última sincronización en Nueva York · {ledger.config.lastSyncAt ? newYorkDateTime(ledger.config.lastSyncAt).replace("T", " ") : "Pendiente"}</p>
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
    <p>Usa el costo actual de una presentación o escribe el costo por pieza con envase. Se aplica a las unidades vendidas y regaladas. Los valores se borran al salir y no cambian el libro.</p>
    {(partial || mix.undated > 0 || mix.excluded > 0) && <p className={styles.warning} role="status">Muestra parcial. {partial && "Falta cargar o verificar el historial. "}Cobros sin fecha en el historial · {mix.undated}. Pedidos sin modalidad en el período · {mix.excluded}.</p>}
    {!mix.products.length && <p>Sin productos de pedidos cobrados para este período.</p>}
    {mix.products.length > 0 && <>
      {!available && <p className={styles.warning}>Costos de recetas o envases incompletos. Puedes introducir importes manuales.</p>}
      <div className={styles.card}>
        {estimate.products.map(p => <div key={p.id} className={styles.product}>
          <div><b>{p.name}</b><p>{p.units} uds. · {money(p.gross)}</p></div>
          <div>{options.length > 0 && <label>Presentación de {p.name}
            <select value={selection[p.id] ?? ""} onChange={event => setSelection({ ...selection, [p.id]: event.target.value })}>
              <option value="">Costo manual</option>
              {options.map(o => <option key={o.id} value={o.id} disabled={o.unit === null}>{o.name} · {o.pieces} uds. · {o.unit === null ? "Incompleto" : money(o.unit) + "/ud."}</option>)}
            </select></label>}
            {!selection[p.id] && <Amount label={"USD por unidad de " + p.name} value={manual[p.id] ?? ""} change={v => setManual({ ...manual, [p.id]: v })} />}
          </div>
          <div className={styles.margin}><b>{p.margin === null ? "Falta costo" : money(p.margin)}</b><p>{percent(p.margin, p.gross)}</p></div>
        </div>)}
        <p>Margen sobre las líneas de producto antes de descuentos del pedido, devoluciones, comisiones y reparto. Las presentaciones prorratean el costo entre sus piezas.</p>
      </div>
      <h3>Delivery y pickup</h3>
      <p>Pedidos pagados según su fecha de cobro en Nueva York. Excluye cancelados y reembolsados por completo. Incluye propinas, descuentos, envío cobrado y devoluciones parciales.</p>
      <div className={styles.channels}>
        {estimate.channels.map(row => <div key={row.name} className={styles.card}>
          <div className={styles.line}><b>{row.name}</b><span>{row.count} pedidos</span></div>
          {row.count > 0 ? <>
            <div className={styles.line}><span>Cobrado</span><b>{money(row.net)}</b></div>
            <div className={styles.line}><span>Comisiones{row.estimated > 0 && " (est.)"}</span><b>{row.incomplete ? "—" : money(row.fees)}</b></div>
            {row.name === "Delivery" && <Amount label="Costo de reparto por pedido (USD)" value={shipping} change={setShipping} />}
            <div className={styles.line}><span>Contribución</span><b>{money(row.contribution)} · {percent(row.contribution, row.net)}</b></div>
            {row.contribution === null && <p>{row.incomplete ? "Revisa las líneas y comisiones de los pedidos." : "Completa los costos para calcularla."}</p>}
          </> : <p>Sin pedidos en este período.</p>}
        </div>)}
      </div>
      <div className={styles.card}>
        <h3>Punto de equilibrio mensual</h3>
        <p>La contribución descuenta materiales, comisiones y reparto. Introduce solo los gastos fijos mensuales, como el alquiler. Evita repetir esos costos variables.</p>
        <Amount label="Gastos fijos mensuales (USD)" value={fixed} change={setFixed} />
        <div className={styles.line} aria-live="polite"><b>Cobros necesarios al mes</b><b>{money(estimate.target)}</b></div>
        <p>{estimate.contribution === null ? "Se necesitan pedidos completos, con fecha y costos." :
          estimate.contribution <= 0 ? "Con esta mezcla, los cobros no cubren los costos variables." :
          "Gastos fijos divididos por el margen de contribución de esta mezcla de ventas (" + percent(estimate.contribution, estimate.net) + ")."}</p>
      </div>
    </>}
  </section>;
}

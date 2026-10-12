"use client";
import { useState } from "react";
import type { FunnelReport, FunnelStage } from "@/lib/funnel";
import styles from "./ConversionFunnel.module.css";

const SERIES = [{ key: "visit", label: "Sesiones" }, { key: "checkout", label: "Checkout" }, { key: "paid", label: "Con pago" }] as const;
const shortDate = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;
export default function FunnelTrend({ report }: { report: FunnelReport }) {
  const [metric, setMetric] = useState<FunnelStage>("visit");
  const { timeline, previous, comparisonReady } = report;
  const label = SERIES.find(s => s.key === metric)!.label;
  const maximum = Math.max(1, ...timeline.map(d => d.counts[metric]), ...(comparisonReady ? previous.timeline.map(d => d.counts[metric]) : []));
  const ceiling = maximum <= 4 ? maximum : Math.ceil(maximum / 4) * 4;
  const x = (i: number) => timeline.length === 1 ? 355 : 38 + 634 * i / (timeline.length - 1);
  const y = (n: number) => 176 - n / ceiling * 144;
  const current = timeline.map((d, i) => ({ ...d, x: x(i), y: y(d.counts[metric]) })).filter(d => d.measured);
  const prior = previous.timeline.map((d, i) => `${x(i)},${y(d.counts[metric])}`).join(" ");
  const ticks = [...new Set([0, Math.round(ceiling / 2), ceiling])];
  const dates = [...new Set([0, Math.floor((timeline.length - 1) / 2), timeline.length - 1])];
  return <div className={styles.section}>
    <div className={styles.sectionHead}><h3>Evolución diaria</h3><div className={styles.toolbar} aria-label="Métrica del gráfico">
      {SERIES.map(s => <button key={s.key} type="button" className={styles.button} aria-pressed={metric === s.key} onClick={() => setMetric(s.key)}>{s.label}</button>)}
    </div></div>
    <div className={styles.chartWrap}>
      <svg className={styles.chart} viewBox="0 0 700 208" role="img" aria-label={`${label} por día. Los datos completos están en la tabla diaria.`}>
        {ticks.map(n => <g key={n}><line x1="38" x2="672" y1={y(n)} y2={y(n)} stroke="currentColor" opacity=".1" /><text x="26" y={y(n) + 4} textAnchor="end" className={styles.chartCount}>{n}</text></g>)}
        {comparisonReady && <polyline points={prior} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" opacity=".45" />}
        <polyline points={current.map(d => `${d.x},${d.y}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" />
        {current.map(d => <circle key={d.date} cx={d.x} cy={d.y} r={timeline.length > 30 ? 2.5 : 4} className={styles.point}><title>{d.date}: {d.counts[metric]} {label.toLowerCase()}</title></circle>)}
        {comparisonReady && timeline.length === 1 && <circle cx={x(0)} cy={y(previous.timeline[0].counts[metric])} r="5" fill="none" stroke="currentColor" opacity=".5" />}
        {dates.map(i => <text key={i} x={x(i)} y="201" textAnchor="middle" className={styles.chartDate}>{shortDate(timeline[i].date)}</text>)}
      </svg>
    </div>
    <div className={styles.legend}><span><i className={styles.lineKey} />Período actual</span>{comparisonReady && <span><i className={`${styles.lineKey} ${styles.previousKey}`} />Período anterior, alineado por día</span>}</div>
    <p className={styles.muted}>Hoy está en curso. Los días anteriores al inicio de la medición quedan sin datos; los pagos pueden completarse más tarde.</p>
    <details className={styles.detail}><summary>Ver datos diarios</summary><div className={styles.tableWrap}><table className={styles.table}>
      <thead><tr><th scope="col">Día de la visita</th><th scope="col">Sesiones</th><th scope="col">Carrito</th><th scope="col">Checkout</th><th scope="col">Con pedido</th><th scope="col">Con pago</th></tr></thead>
      <tbody>{timeline.map(d => <tr key={d.date}><th scope="row">{d.date}</th>{(["visit", "cart", "checkout", "order", "paid"] as const).map(k => <td key={k}>{d.measured ? d.counts[k] : "Sin datos"}</td>)}</tr>)}</tbody>
    </table></div></details>
  </div>;
}

"use client";
import { useMemo, useState } from "react";
import type { Order } from "@/lib/types";
import { filterSalesSource, hasRecordedPayment, websitePayment, websiteSalesSummary, type SalesSource } from "@/lib/websiteSales";
import { fmtCents, fmtCentsShort, formatOrderDate } from "@/lib/format";
import { STRIPE_FIXED_CENTS, STRIPE_PCT } from "@/lib/fees";
import { totalPropinas } from "@/lib/ingresos";
import { porCobrar } from "@/lib/porCobrar";
import { ordersToCsv } from "@/lib/exportCsv";
import { inPaymentWindow, paymentDate } from "@/lib/paymentDate";
import { usePaymentDates } from "./usePaymentDates";
import SectionLabel from "@/components/ui/SectionLabel";
import HelpTip from "@/components/ui/HelpTip";
import Icon, { IconLabel } from "@/components/ui/Icon";
const PAY_LABEL: Record<string, string> = { apple: "Apple Pay", google: "Google Pay", card: "Tarjeta", zelle: "Zelle", cash: "Efectivo", other: "Otro" };

function downloadCsv(orders: Order[]) {
  const blob = new Blob(["﻿" + ordersToCsv(orders)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `not-a-croissant-ventas-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Ventas (revenue by period + product analytics) ───────────────────
type AnalyticsWindow = 7 | 30 | 0; // days; 0 = all time

export default function WebsiteSales({ orders: allOrders, onOpen, onAnalytics }: { orders: Order[]; onOpen?: (order: Order) => void; onAnalytics?: () => void }) {
  const [source, setSource] = useState<SalesSource>("all");
  const orders = useMemo(() => filterSalesSource(allOrders, source), [allOrders, source]);
  usePaymentDates(orders);
  const now = Date.now();
  const paid = useMemo(() => orders.filter(hasRecordedPayment), [orders]);
  const [win, setWin] = useState<AnalyticsWindow>(30);

  const sum = (days: number) => websiteSalesSummary(paid, days, now).net;
  const count = (days: number) => paid.filter(o => inPaymentWindow(o, days, now)).length;
  const undated = paid.filter(o => paymentDate(o) === null);
  const periods = [
    { label: "Hoy", days: 1 }, { label: "7 días", days: 7 },
    { label: "30 días", days: 30 }, { label: "Total", days: 0 },
  ];

  // El dinero que te deben, abierto por montones. Ver porCobrar.ts: la cifra
  // de antes sumaba pedidos CANCELADOS y te mandaba a la pestaña Pagos, donde
  // sólo están los Zelle — así que no cuadraba con nada que pudieras mirar.
  const deuda = useMemo(() => porCobrar(orders), [orders]);

  // Analytics over the selected window: best-sellers, AOV, payment mix.
  const analytics = useMemo(() => {
    const scoped = paid.filter((o) => inPaymentWindow(o, win, now));
    const summary = websiteSalesSummary(scoped, 0, now);
    const revenue = summary.net;
    const propinas = totalPropinas(scoped);
    // El ticket promedio va CON las propinas, como todo lo demás: la propina es
    // dinero del obrador igual que el pan, y sacarla de aquí obligaba a explicar
    // por qué un número de esta pantalla cuenta distinto que los otros.
    const aov = scoped.length ? Math.round(revenue / scoped.length) : 0;

    const byProduct: Record<string, { name: string; emoji: string; units: number; cents: number }> = {};
    let itemsRevenue = 0;
    for (const o of scoped.filter(o => o.paymentStatus === "paid" && !o.cancelledAt)) {
      for (const it of o.items ?? []) {
        const k = it.productId || it.name;
        if (!byProduct[k]) byProduct[k] = { name: it.name, emoji: it.emoji, units: 0, cents: 0 };
        byProduct[k].units += it.qty;
        byProduct[k].cents += it.lineTotalCents;
        itemsRevenue += it.lineTotalCents;
      }
    }
    const products = Object.values(byProduct).sort((a, b) => b.cents - a.cents);

    const byPay: Record<string, number> = {};
    // Con la propina dentro: el desglose por método tiene que sumar lo mismo
    // que "Cobrado en el período". Si uno lleva propinas y el otro no, la
    // resta que no cuadra parece un pedido perdido.
    for (const o of scoped) byPay[o.paymentMethod] = (byPay[o.paymentMethod] ?? 0) + websitePayment(o).net;
    const payments = Object.entries(byPay).sort((a, b) => b[1] - a[1]);

    // What Stripe keeps on the card sales of this window (Zelle/cash pay none).
    const fees = summary.fees;

    return { ...summary, revenue, propinas, aov, orders: scoped.length, products, itemsRevenue, payments, fees };
  }, [paid, win, now]);

  return (
    <>
      <div className="card" style={{ padding: 16, display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <div><strong>¿De dónde llegan tus compradores?</strong><p style={{ fontSize: 12, color: "var(--text-faint)", margin: "6px 0 0" }}>Las visitas, la conversión y las campañas tienen su propio apartado de Analítica web.</p></div>
        {onAnalytics ? <button type="button" className="btn" onClick={onAnalytics}>Abrir Analítica web</button> : <a className="btn" href="/app/admin?s=analitica">Abrir Analítica web</a>}
      </div>
      <label style={{ display: "grid", gap: 6 }}>Origen del pedido<select className="field" value={source} onChange={e => setSource(e.target.value as SalesSource)}><option value="all">Todos los pedidos del panel</option><option value="app">Compras online</option><option value="manual">Pedidos manuales</option><option value="unknown">Históricos sin origen registrado</option></select></label>
      <p style={{ fontSize: 12, color: "var(--text-faint)" }}>Ingresos por fecha de cobro · hora de Nueva York. Incluyen propinas y descuentan las devoluciones registradas del pedido original; no es un informe de devoluciones por fecha de reembolso.</p>
      {undated.length > 0 && <div className="card" role="status" style={{ padding: 14 }}>{undated.length} pagos antiguos ({fmtCents(websiteSalesSummary(undated, 0, now).net)}) sin fecha de cobro comprobada. Están en Total; quedan fuera de los períodos hasta completar la fecha desde el pedido.</div>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, flex: "none" }}>
        {periods.map((p) => (
          <div key={p.label} className="card" style={{ padding: 14, borderRadius: 16, flex: "none" }}>
            <div className="display" style={{ fontSize: 22, color: "var(--terracotta)" }}>{fmtCentsShort(sum(p.days))}</div>
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginTop: 2 }}>
              {p.label} · {count(p.days)} {count(p.days) === 1 ? "pago" : "pagos"}
            </div>
          </div>
        ))}
      </div>

      {deuda.totalCents > 0 && (
        <div className="card" style={{ padding: "12px 16px", flex: "none", background: "var(--cream-alt)", fontSize: 13 }}>
          <div>
            <Icon name="clock" size={13} style={{ display: "inline-block", verticalAlign: "-2px", marginRight: 5 }} />
            <b>{fmtCents(deuda.totalCents)}</b> sin cobrar todavía.
          </div>
          {/* Abierto por montones, y no una cifra sola, porque una cifra sola
              no se puede comprobar: hay que poder ver de dónde sale cada peso
              y qué hay que hacer con él. */}
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 5 }}>
            {deuda.montones.map((m) => (
              <div key={m.etiqueta} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5 }}>
                <span style={{ color: "rgb(var(--ink-rgb) / .75)", minWidth: 0 }}>
                  {m.etiqueta} <span style={{ color: "var(--text-faint)" }}>· {m.pedidos} {m.pedidos === 1 ? "pedido" : "pedidos"}{m.accion ? ` · ${m.accion}` : ""}</span>
                </span>
                <span style={{ fontWeight: 700, flex: "none" }}>{fmtCents(m.cents)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Analytics ── */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flex: "none", marginTop: 4 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><SectionLabel>Analítica</SectionLabel><HelpTip align="left" text="Elige el período (7 días, 30 días o todo) para ver el ticket promedio, los productos más vendidos y el desglose por método de pago." /></span>
        <div style={{ display: "flex", gap: 4, background: "var(--cream-alt)", borderRadius: 999, padding: 3 }}>
          {([[7, "7d"], [30, "30d"], [0, "Todo"]] as [AnalyticsWindow, string][]).map(([w, lbl]) => (
            <button
              key={w}
              onClick={() => setWin(w)}
              className="btn"
              style={{ padding: "5px 12px", fontSize: 11.5, fontWeight: 700, borderRadius: 999, background: win === w ? "#fff" : "transparent", color: win === w ? "var(--terracotta)" : "var(--text-faint)", boxShadow: win === w ? "var(--card-shadow)" : "none" }}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, flex: "none" }}>
        <div className="card" style={{ padding: 14, borderRadius: 16, flex: "none" }}>
          <div className="display" style={{ fontSize: 20, color: "var(--ink)" }}>{fmtCents(analytics.aov)}</div>
          <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginTop: 2 }}>Ticket promedio</div>
        </div>
        <div className="card" style={{ padding: 14, borderRadius: 16, flex: "none" }}>
          <div className="display" style={{ fontSize: 20, color: "var(--ink)" }}>{analytics.orders}</div>
          <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginTop: 2 }}>Cobros registrados</div>
        </div>
      </div>

      {/* Revenue is what customers paid; this is what survives Stripe's cut. */}
      {analytics.orders > 0 && (
        <div className="card" style={{ padding: "12px 16px", flex: "none", display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "rgb(var(--ink-rgb) / .7)" }}>Cobrado menos devoluciones</span>
            <span style={{ fontWeight: 700 }}>{fmtCents(analytics.revenue)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Devoluciones de estos pedidos</span><b>{fmtCents(analytics.refunds)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Descuentos aplicados al vender</span><b>{fmtCents(analytics.discounts)}</b></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span>Envíos cobrados al vender</span><b>{fmtCents(analytics.delivery)}</b></div>
          <p style={{ fontSize: 12 }}>Los descuentos y envíos ya están incluidos en el total; no se vuelven a sumar ni restar. No se distribuyen las devoluciones entre productos, envíos y propinas.</p>
          {/* La propina cuenta como venta en todos los números de la pantalla.
              Esta línea no la resta: sólo dice cuánta de esa venta vino de
              propinas, que es lo que hace falta para saber si un mes bueno lo
              fue por el pan o por lo que dejaron de más. */}
          {analytics.propinas > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-faint)" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                Propinas registradas al cobrar
                <HelpTip text="Propinas anotadas en los pedidos del período, antes de devoluciones. Están incluidas en el cobro original; no se suman otra vez." />
              </span>
              <span style={{ fontWeight: 700 }}>{fmtCents(analytics.propinas)}</span>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "rgb(var(--ink-rgb) / .7)", display: "inline-flex", alignItems: "center", gap: 6 }}>
              Comisiones {analytics.estimatedFees ? `(incluye ${analytics.estimatedFees} estimadas)` : analytics.unverifiedFees ? "comprobadas hasta ahora" : "registradas"}
              <HelpTip text={`Se usa la comisión registrada por Stripe. Cuando falta en un cobro online confirmado, se estima ${STRIPE_PCT}% + ${STRIPE_FIXED_CENTS}¢; la tarifa real puede variar. Las facturas pagadas fuera de Stripe no llevan comisión. Una factura sin origen de pago confirmado queda pendiente de verificar.`} />
            </span>
            <span style={{ fontWeight: 700 }}>− {fmtCents(analytics.fees)}</span>
          </div>
          {analytics.unverifiedFees > 0 && <p role="status" style={{ fontSize: 12, margin: 0 }}>{analytics.unverifiedFees} {analytics.unverifiedFees === 1 ? "factura tiene su comisión pendiente" : "facturas tienen sus comisiones pendientes"} de verificar. El total mostrado aún no incluye esos gastos.</p>}
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, borderTop: "1px dashed rgb(var(--ink-rgb) / .25)", paddingTop: 6 }}>
            <span>{analytics.unverifiedFees ? "Ingreso provisional después de comisiones" : "Ingreso después de comisiones"}</span>
            <span style={{ color: "var(--terracotta)" }}>{fmtCents(analytics.revenue - analytics.fees)}</span>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Importe orientativo de los pedidos. No representa el beneficio del negocio ni un depósito bancario.</div>
        </div>
      )}


      {/* Best-sellers */}
      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none", marginTop: 4 }}>
        Productos vendidos antes de descuentos y devoluciones parciales
      </div>
      {analytics.products.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13, padding: 16 }}>Sin ventas en este período.</div>
      ) : (
        <div className="card" style={{ padding: "6px 14px", flex: "none" }}>
          {analytics.products.map((p, i) => {
            const pct = analytics.itemsRevenue ? Math.round((p.cents / analytics.itemsRevenue) * 100) : 0;
            return (
              <div key={p.name} style={{ padding: "10px 0", borderTop: i === 0 ? "none" : "1px solid rgb(var(--ink-rgb) / .08)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 13.5 }}>
                  <span style={{ fontWeight: 700 }}>{p.emoji} {p.name}</span>
                  <span style={{ fontWeight: 700, color: "var(--terracotta)" }}>{fmtCents(p.cents)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 5, gap: 10 }}>
                  <div style={{ flex: 1, height: 6, borderRadius: 999, background: "var(--cream-alt)", overflow: "hidden" }}>
                    <div style={{ width: `${pct}%`, height: "100%", background: "var(--terracotta)", borderRadius: 999 }} />
                  </div>
                  <span style={{ fontSize: 11, color: "var(--text-faint)", fontWeight: 700, minWidth: 78, textAlign: "right" }}>
                    {p.units} u · {pct}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Payment method breakdown */}
      {analytics.payments.length > 0 && (
        <>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none", marginTop: 4 }}>
            Por método de pago
          </div>
          <div className="card" style={{ padding: "6px 14px", flex: "none" }}>
            {analytics.payments.map(([method, cents], i) => (
              <div key={method} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "9px 0", borderTop: i === 0 ? "none" : "1px solid rgb(var(--ink-rgb) / .08)" }}>
                <span>{PAY_LABEL[method as Order["paymentMethod"]] ?? method}</span>
                <span style={{ fontWeight: 700 }}>{fmtCents(cents)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <button
        onClick={() => downloadCsv(orders)}
        className="btn"
        disabled={orders.length === 0}
        style={{ flex: "none", background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", padding: 12, fontSize: 13, fontWeight: 700, marginTop: 4 }}
      >
        <IconLabel name="download" size={14}>Descargar pedidos cargados (CSV)</IconLabel>
      </button>
      <HelpTip align="right" text="Exporta los pedidos cargados del origen elegido, incluidos los pendientes y cancelados. El CSV no se limita al período de la analítica; revisa el estado de cada fila." />

      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none" }}>
        Pagos recientes
      </div>
      {paid.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13.5, padding: 20 }}>
          Todavía no hay pagos confirmados.
        </div>
      ) : (
        [...paid].sort((a, b) => (paymentDate(b) ?? 0) - (paymentDate(a) ?? 0)).slice(0, 25).map((o) => (
          <div key={o.id} className="card" style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flex: "none" }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>{onOpen ? <button type="button" className="btn" onClick={() => onOpen(o)} aria-label={`Abrir pedido ${o.orderNum}`}>{o.orderNum} · {o.customerName} →</button> : <>{o.orderNum} · {o.customerName}</>}</div>
              <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 2 }}>
                {paymentDate(o) ? formatOrderDate(paymentDate(o)!) : "Fecha de cobro sin confirmar"} · {PAY_LABEL[o.paymentMethod] ?? o.paymentMethod}
              </div>
            </div>
            <div style={{ fontWeight: 700, color: "var(--terracotta)" }}>{fmtCents(websitePayment(o).net)}</div>
          </div>
        ))
      )}
    </>
  );
}



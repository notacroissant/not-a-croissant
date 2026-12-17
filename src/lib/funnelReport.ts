import { emptyFunnel, FUNNEL_SOURCES, FUNNEL_STAGES, FUNNEL_SOURCE_LABELS, type FunnelCampaign, type FunnelCounts, type FunnelDevice, type FunnelPeriod, type FunnelReport, type FunnelSource, type FunnelWindow } from "./funnel";

export type FunnelDay = { date: string; counts?: Partial<FunnelCounts>; sources?: Partial<Record<FunnelSource, Partial<FunnelCounts>>>; devices?: Partial<Record<FunnelDevice, Partial<FunnelCounts>>>; campaigns?: Record<string, Partial<FunnelCounts>> };
export function funnelDate(now = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export const shiftFunnelDate = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export function funnelRange(days: FunnelWindow, now: number) {
  const to = funnelDate(now), from = shiftFunnelDate(to, 1 - days);
  return { from, to, previousFrom: shiftFunnelDate(from, -days), previousTo: shiftFunnelDate(from, -1) };
}
export function addFunnelCounts(target: FunnelCounts, value?: Partial<FunnelCounts>) {
  for (const key of FUNNEL_STAGES) { const n = value?.[key]; if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) target[key] += n; }
  return target;
}
export function buildFunnelReport(days: FunnelWindow, now: number, rows: FunnelDay[], trackingSince: string | null, campaigns: FunnelCampaign[]): FunnelReport {
  const range = funnelRange(days, now), byDate = new Map(rows.map(row => [row.date, row]));
  const period = (from: string, to: string): FunnelPeriod => {
    const totals = emptyFunnel(), sources = FUNNEL_SOURCES.map(source => ({ source, counts: emptyFunnel() }));
    const devices = (["mobile", "desktop"] as const).map(device => ({ device, counts: emptyFunnel() }));
    const timeline = Array.from({ length: days }, (_, index) => {
      const date = shiftFunnelDate(from, index), row = byDate.get(date), counts = addFunnelCounts(emptyFunnel(), row?.counts);
      addFunnelCounts(totals, counts);
      for (const item of sources) addFunnelCounts(item.counts, row?.sources?.[item.source]);
      for (const item of devices) addFunnelCounts(item.counts, row?.devices?.[item.device]);
      return { date, counts, measured: !!trackingSince && date >= trackingSince };
    });
    return { from, to, totals, sources: sources.filter(s => s.counts.visit > 0), devices, timeline };
  };
  const current = period(range.from, range.to), previous = period(range.previousFrom, range.previousTo);
  const campaignCounts = (id: string, from: string, to: string) => rows.filter(r => r.date >= from && r.date <= to).reduce((sum, row) => addFunnelCounts(sum, row.campaigns?.[id]), emptyFunnel());
  return { ...current, days, trackingSince, generatedAt: now, previous,
    comparisonReady: !!trackingSince && trackingSince <= range.previousFrom,
    campaigns: campaigns.map(c => ({ ...c, counts: campaignCounts(c.id, current.from, current.to), previousCounts: campaignCounts(c.id, previous.from, previous.to) })),
  };
}

export const funnelRate = (part: number, total: number): number | null => total > 0 ? part / total * 100 : null;
export const funnelPercent = (part: number, total: number) => total > 0 ? `${(part / total * 100).toLocaleString("es", { maximumFractionDigits: 1 })}%` : "—";
export function funnelChange(current: number, previous: number): string {
  if (!previous) return current ? "Sin base anterior" : "Sin actividad en ambos períodos";
  const change = (current - previous) / previous * 100;
  return `${change > 0 ? "+" : ""}${change.toLocaleString("es", { maximumFractionDigits: 1 })}% vs. período anterior`;
}
/** Funnel stages are cumulative within the original session cohort.
 * A created order exits this group even while its payment is pending. */
export function openCarts({ cart, checkout, order }: FunnelCounts) {
  if (!cart || checkout > cart || order > checkout || order < 0) return null;
  return {
    total: cart - order,
    share: funnelPercent(cart - order, cart),
    beforeCheckout: cart - checkout,
    inCheckout: checkout - order,
  };
}
const NEXT_STEP = ["visita a carrito", "carrito a checkout", "checkout a pedido", "pedido a pago"];
export function funnelInsights(report: FunnelReport): { title: string; body: string }[] {
  const c = report.totals, insights: { title: string; body: string }[] = [];
  if (c.visit < 30) insights.push({ title: "Todavía estamos reuniendo datos", body: `${c.visit} sesiones medidas. Son señales iniciales: evita decidir qué canal funciona mejor con una muestra tan pequeña.` });
  const gaps = FUNNEL_STAGES.slice(1).map((key, i) => ({ index: i, count: Math.max(0, c[FUNNEL_STAGES[i]] - c[key]), before: c[FUNNEL_STAGES[i]] }));
  const largest = gaps.toSorted((a, b) => b.count - a.count)[0];
  if (largest?.count) insights.push({ title: `Mayor caída: de ${NEXT_STEP[largest.index]}`, body: `${largest.count} de ${largest.before} sesiones aún no han avanzado. ${[
    "Comprueba que el catálogo, los precios y la disponibilidad se entiendan al entrar.",
    "Revisa que la fecha, el coste de entrega y el botón para continuar estén claros.",
    "Revisa los campos del formulario y las condiciones de entrega desde un móvil.",
    "Puede haber entregas pendientes de confirmar o pagos por Zelle en revisión. Consulta los pedidos antes de contactar a alguien.",
  ][largest.index]}` });
  const source = report.sources.toSorted((a, b) => b.counts.visit - a.counts.visit)[0];
  if (source) insights.push({ title: `${FUNNEL_SOURCE_LABELS[source.source]} trae más visitas`, body: `${source.counts.visit} sesiones (${funnelPercent(source.counts.visit, c.visit)} del período). ${source.source === "direct" ? "Usa enlaces de campaña en tus publicaciones para reconocer mejor su origen." : `${source.counts.paid} llegaron a un pago confirmado. Compara también las compras, además del tráfico.`}` });
  return insights.slice(0, 3);
}

/** One aggregate export, no customer records. Escape spreadsheet formula prefixes. */
export function funnelCsv(report: FunnelReport) {
  const lines: (string | number)[][] = [["seccion", "periodo", "fecha_o_segmento", "medicion_disponible", "sesiones", "carrito", "checkout", "con_pedido", "con_pago", "conversion_pago_pct"]];
  const append = (section: string, period: string, label: string, counts: FunnelCounts, measured = true) => lines.push([section, period, label, measured ? "si" : "no", ...FUNNEL_STAGES.map(k => counts[k]), measured ? funnelRate(counts.paid, counts.visit) ?? "" : ""]);
  for (const [name, period] of [["actual", report], ["anterior", report.previous]] as const) {
    append("total", name, `${period.from} / ${period.to}`, period.totals, name === "actual" ? !!report.trackingSince && report.trackingSince <= period.to : report.comparisonReady);
    for (const day of period.timeline) append("diario", name, day.date, day.counts, day.measured);
    for (const row of period.sources) append("canal", name, FUNNEL_SOURCE_LABELS[row.source], row.counts);
    for (const row of period.devices) append("dispositivo", name, row.device, row.counts);
  }
  for (const campaign of report.campaigns) { append("campana", "actual", campaign.name, campaign.counts); append("campana", "anterior", campaign.name, campaign.previousCounts); }
  const cell = (value: string | number) => { let s = String(value); if (typeof value === "string" && /^[=+\-@\t\r]/.test(s.trimStart())) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  return "\uFEFF" + lines.map(row => row.map(cell).join(",")).join("\r\n");
}

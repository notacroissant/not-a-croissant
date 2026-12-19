import { effectiveTimeSlot, orderDeliveryWindow, orderTimeWindowLabel, type TimeSlot } from './serviceSchedule';
import type { Order, OrderItem, OrderStatus } from "./types";

export const KITCHEN_ZONE = "America/New_York";
export type Preparation = "bake" | "frozen" | "other" | "unknown";
export const PREPARATION_LABEL: Record<Preparation, string> = {
  bake: "Hornear", frozen: "Entregar congeladas", other: "Otros productos", unknown: "Por clasificar",
};
const CORE: Record<string, Preparation> = { cf: "bake", cz: "frozen", dl: "bake", jq: "bake", cp: "bake" };
export interface KitchenConfig { kinds: Record<string, Preparation>; trayCapacity: number }
export interface KitchenMeta {
  approvedSignature?: string;
  approvedAt?: number;
  approvedBy?: string;
  lastAction?: { from: OrderStatus; to: OrderStatus; at: number; by: string; signature: string } | null;
}
export interface KitchenLine {
  productId: string; name: string; units: number | null; kind: Preparation; filled: boolean;
}
export type KitchenStage = "review" | "queued" | "working" | "ready" | "transit" | "done" | "excluded";
export interface KitchenOrder {
  id: string; orderNum: string; customerName: string; createdAt: number;
  timeSlot?: TimeSlot | null;
  fixedDeliveryHours?: string;
  date: string | null; confirmed: boolean; fulfillment: "pickup" | "delivery";
  status: OrderStatus; paid: boolean; paymentPending: boolean; approved: boolean;
  lines: KitchenLine[]; note: string; stage: KitchenStage; reasons: string[];
  version: string; canUndo: boolean; undoStatus: OrderStatus | null;
}
export interface KitchenData {
  date: string; orders: KitchenOrder[]; config: KitchenConfig;
  products: { id: string; name: string; kind: Preparation }[];
  role: "admin" | "kitchen"; syncedAt: number; complete: boolean;
}

export const MAX_READY_BATCH = 20;
export function hasValidKitchenProducts(o: KitchenOrder): boolean {
  return o.lines.length > 0 && o.lines.every(l => l.units !== null && l.kind !== "unknown");
}
export function canMarkKitchenReady(o: KitchenOrder): boolean {
  return o.stage !== "excluded" && (o.status === 0 || o.status === 1) && o.confirmed && (o.paid || o.approved) && hasValidKitchenProducts(o);
}
export function needsKitchenAttention(o: KitchenOrder): boolean { return o.stage !== "excluded" && o.stage !== "done"; }
export function compareKitchenPriority(a: KitchenOrder, b: KitchenOrder): number {
  const rank: Record<KitchenStage, number> = { review: 0, queued: 1, working: 2, ready: 3, transit: 4, done: 5, excluded: 6 };
  const slot = (o: KitchenOrder) => o.timeSlot === "morning" ? 0 : o.timeSlot === "midday" ? 1 : 2;
  return (a.date || "").localeCompare(b.date || "") || rank[a.stage] - rank[b.stage] || slot(a) - slot(b) || a.createdAt - b.createdAt || a.orderNum.localeCompare(b.orderNum);
}

export function kitchenDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: KITCHEN_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function validKitchenDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const parsed = new Date(`${v}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
}
export function kitchenConfig(raw: Record<string, unknown> = {}): KitchenConfig {
  const kinds: Record<string, Preparation> = {};
  if (raw.kinds && typeof raw.kinds === "object" && !Array.isArray(raw.kinds)) {
    for (const [id, value] of Object.entries(raw.kinds)) {
      if (isPreparation(value)) kinds[id] = value;
    }
  }
  return { kinds, trayCapacity: typeof raw.trayCapacity === "number" && Number.isInteger(raw.trayCapacity) && raw.trayCapacity > 0 && raw.trayCapacity <= 100 ? raw.trayCapacity : 0 };
}
export function isPreparation(v: unknown): v is Preparation { return typeof v === "string" && ["bake", "frozen", "other", "unknown"].includes(v); }
export function preparationFor(id: string, config: KitchenConfig): Preparation { return (Object.hasOwn(config.kinds, id) ? config.kinds[id] : undefined) ?? (Object.hasOwn(CORE, id) ? CORE[id] : "unknown"); }

/** Use the unit saved on the order, never a price or the current catalog. */
export function physicalUnits(line: Pick<OrderItem, "qty" | "unit">): number | null {
  if (typeof line.qty !== "number" || !Number.isFinite(line.qty) || line.qty <= 0 || !["dozen", "unit"].includes(line.unit)) return null;
  const units = line.qty * (line.unit === "dozen" ? 12 : 1);
  return Math.abs(units - Math.round(units)) < 0.000001 ? Math.round(units) : null;
}

/** A release must stop applying after a date, quantity or payment edit. */
export function productionSignature(o: Order): string {
  return JSON.stringify([o.confirmedDate || null, o.pickupDate || null, o.fulfillment, o.paymentStatus, o.balanceDueCents || 0,
    ...(effectiveTimeSlot(o) ? [effectiveTimeSlot(o)] : []),
    [...(o.items || [])].map(l => [l.productId, l.unit, l.qty]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))]);
}
export function isTestOrder(o: Order, privateNote: string): boolean {
  return /pedido de prueba|no preparar|no producir/i.test(`${privateNote} ${o.adminNote || ""}`);
}

/** Only this projection leaves the server for the production role. No addresses, emails, money or receipts. */
export function toKitchenOrder(o: Order, meta: KitchenMeta, config: KitchenConfig, privateNote: string, version: string, uid: string, admin: boolean, now = Date.now()): KitchenOrder {
  const date = o.confirmedDate || o.pickupDate || null;
  const confirmed = validKitchenDate(o.confirmedDate);
  // OCR receipt matching is not proof of funds. Only an explicitly recorded
  // administrator release (or a bank-verified payment) allows production.
  const approved = Boolean(meta.approvedSignature) && meta.approvedSignature === productionSignature(o);
  const paid = o.paymentStatus === "paid" && !(o.balanceDueCents && o.balanceDueCents > 0);
  const lines = (o.items || []).map(l => ({ productId: l.productId, name: (l.name || l.productId) + (l.promotionGift ? " · Regalo" : ""), units: physicalUnits(l), kind: preparationFor(l.productId, config), filled: ["dl", "jq", "cp"].includes(l.productId) || /rellena|filled/i.test(l.name) }));
  const reasons: string[] = [];
  const excluded = !!o.cancelledAt || o.paymentStatus === "refunded" || isTestOrder(o, privateNote);
  if (excluded) reasons.push(o.cancelledAt ? "Cancelado" : o.paymentStatus === "refunded" ? "Reembolsado" : "Pedido de prueba · no preparar");
  if (!confirmed) reasons.push("Falta confirmar la fecha");
  if (!paid && !approved) reasons.push("Pago pendiente · necesita autorización para preparar");
  if (!lines.length || lines.some(l => l.units === null)) reasons.push("Revisar cantidades");
  if (lines.some(l => l.kind === "unknown")) reasons.push("Clasificar productos");
  let stage: KitchenStage = "review";
  if (excluded) stage = "excluded";
  else if (o.status === 4) stage = "done";
  else if (o.status === 3) stage = "transit";
  else if (o.status === 2) stage = "ready";
  else if (o.status === 1) stage = "working";
  else if (!reasons.length) stage = "queued";
  const last = meta.lastAction;
  const canUndo = !!last && now - last.at < 60_000 && now >= last.at && last.to === o.status && last.signature === productionSignature(o) && (admin || last.by === uid) && !excluded;
  return {
    id: o.id, orderNum: o.orderNum, customerName: o.customerName || "Cliente", createdAt: o.createdAt || 0,
    timeSlot: effectiveTimeSlot(o),
    ...(orderDeliveryWindow(o) ? { fixedDeliveryHours: orderTimeWindowLabel(o) } : {}),
    date: validKitchenDate(date) ? date : null, confirmed, fulfillment: o.fulfillment, status: o.status,
    paid, paymentPending: !paid, approved, lines, stage, reasons, version, canUndo, undoStatus: canUndo && last ? last.from : null,
    note: [o.notes, admin ? privateNote : null].filter(Boolean).join("\n").slice(0, 2000),
  };
}

export interface ProductionRow {
  id: string; name: string; kind: Preparation; filled: boolean;
  total: number; pending: number; working: number; ready: number;
}
export interface ProductionPlanRow extends ProductionRow {
  review: number; expected: number; quantitiesComplete: boolean;
}
export function productionFor(orders: KitchenOrder[], date: string) {
  const day = orders.filter(o => o.date === date);
  const firm = day.filter(o => !["review", "excluded"].includes(o.stage));
  const review = day.filter(o => o.stage === "review");
  const rows = new Map<string, ProductionRow>();
  for (const o of firm) for (const l of o.lines) {
    if (l.units === null) continue;
    const key = `${l.productId}:${l.kind}`;
    const row = rows.get(key) ?? { id: key, name: l.name, kind: l.kind, filled: l.filled, total: 0, pending: 0, working: 0, ready: 0 };
    row.total += l.units;
    if (o.status === 0) row.pending += l.units;
    else if (o.status === 1) row.working += l.units;
    else row.ready += l.units;
    rows.set(key, row);
  }
  const list = [...rows.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, "es"));
  // Planning includes requests awaiting confirmation. This never releases them
  // for preparation or changes the confirmed totals used by the workflow.
  const planned = new Map<string, ProductionPlanRow>();
  for (const o of day.filter(o => o.stage !== "excluded")) for (const l of o.lines) {
    const key = `${l.productId}:${l.kind}`;
    const row = planned.get(key) ?? { ...(rows.get(key) ?? { id: key, name: l.name, kind: l.kind, filled: l.filled, total: 0, pending: 0, working: 0, ready: 0 }), review: 0, expected: 0, quantitiesComplete: true };
    if (l.units === null) row.quantitiesComplete = false;
    else if (o.stage === "review") row.review += l.units;
    row.expected = row.total + row.review;
    planned.set(key, row);
  }
  const plannedRows = [...planned.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, "es"));
  const sum = (kind: Preparation, field: "total" | "pending" | "working" | "ready") => list.filter(l => l.kind === kind).reduce((n, l) => n + l[field], 0);
  return { rows: list, plannedRows, firm, review, forecastQuantitiesComplete: !review.some(o => !o.lines.length || o.lines.some(l => l.units === null || l.kind === "unknown")), quantitiesComplete: !firm.some(o => !o.lines.length || o.lines.some(l => l.units === null || l.kind === "unknown")), bake: sum("bake", "total"), frozen: sum("frozen", "total"), bakePending: sum("bake", "pending"), frozenPending: sum("frozen", "pending"), filled: list.filter(l => l.kind === "bake" && l.filled).reduce((n, l) => n + l.total, 0),
    plannedFilled: plannedRows.filter(l => l.kind === "bake" && l.filled).reduce((n, l) => n + l.expected, 0),
    forecastBake: review.flatMap(o => o.lines).filter(l => l.kind === "bake").reduce((n, l) => n + (l.units ?? 0), 0),
    forecastFrozen: review.flatMap(o => o.lines).filter(l => l.kind === "frozen").reduce((n, l) => n + (l.units ?? 0), 0) };
}

export function unitLabel(n: number): string {
  const dozens = Math.floor(n / 12), rest = n % 12;
  return dozens ? `${dozens} doc${rest ? ` + ${rest} u` : ""}` : `${n} u`;
}
export const STAGE_LABEL: Record<KitchenStage, string> = { review: "Por revisar", queued: "Por preparar", working: "En preparación", ready: "Listos", transit: "En reparto", done: "Entregados", excluded: "Excluidos" };

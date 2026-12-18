// Purchase prices are entered privately in USD. Calculated costs stay in fractional cents.
export const fields = {
  white: "Azúcar blanca · USD", whiteLb: "Paquete de blanca · lb",
  brown: "Azúcar morena · USD", brownLb: "Paquete de morena · lb",
  whiteG: "Blanca por tanda · g", brownG: "Morena por tanda · g", syrupYield: "Docenas por tanda",
  dulce: "Balde · USD", weight: "Contenido · kg", portion: "Relleno por pieza · g",
  eggs: "Huevos · USD por 60", milk: "Leche · USD por galón", starch: "Fécula · USD por libra",
  yolks: "Yemas por tanda", sugarG: "Azúcar blanca · g", starchG: "Fécula · g", milkMl: "Leche · ml",
  creamYield: "Piezas por tanda", vanilla: "Vainilla por tanda · USD",
  ham: "Jamón · USD", hamSlices: "Fetas de jamón por paquete", hamUsed: "Fetas de jamón por pieza",
  cheese: "Queso · USD", cheeseSlices: "Fetas de queso por paquete", cheeseUsed: "Fetas de queso por pieza",
  bags: "Paquete de Ziploc · USD", bagCount: "Bolsas por paquete", capacity: "Piezas por bolsa",
  roll: "Rollo de vacío · USD", length: "Largo total del rollo", cut: "Corte por docena",
  delivery: "Reparto por pedido · USD", monthly: "Gastos fijos mensuales · USD",
};
export type CostKey = keyof typeof fields;
export const keys = Object.keys(fields) as CostKey[];
export type CostValues = Record<CostKey, number | null>;
export type CostProfile = { version: number; base: string; values: CostValues };
export const emptyValues = () => Object.fromEntries(keys.map(key => [key, null])) as CostValues;
export function validCost(key: CostKey, value: unknown): value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value > 100000) return false;
  if (["delivery", "monthly", "vanilla"].includes(key)) return value >= 0 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;
  if (["hamSlices", "cheeseSlices", "bagCount", "capacity", "yolks"].includes(key)) return Number.isInteger(value) && value >= 1;
  return value >= 0.001;
}
export function validValues(values: unknown): values is CostValues {
  if (!values || typeof values !== "object" || Array.isArray(values) || Object.keys(values).length !== keys.length) return false;
  const v = values as CostValues;
  return keys.every(k => Object.hasOwn(v, k) && (v[k] === null || validCost(k, v[k])))
    && (v.length === null || v.cut === null || v.cut <= v.length);
}

export type TierCost = { wholesale: number | null; retail: number | null };
export type BaseCost = { id: string; name: string; pieces: number; food: number | null; box: number | null };
function sum(...numbers: (number | null)[]) {
  return numbers.some(n => n === null) ? null : numbers.reduce<number>((s, n) => s + n!, 0);
}
function portion(price: number | null, size: number | null, usage: number | null, factor = 1) {
  return price === null || !size || usage === null ? null : price * 100 * usage / (size * factor);
}
export function productCosts(v: CostValues, base?: BaseCost) {
  const lb = 453.59237;
  const syrup = sum(portion(v.white, v.whiteLb, v.whiteG, lb), portion(v.brown, v.brownLb, v.brownG, lb));
  const dough = base?.pieces === 12 ? base.food : null;
  const classic = sum(dough === null ? null : dough / 12, syrup === null || !v.syrupYield ? null : syrup / (v.syrupYield * 12));
  const boxed = sum(classic, base?.box == null ? null : base.box / 12);
  const dulce = portion(v.dulce, v.weight, v.portion, 1000);
  const savory = sum(portion(v.ham, v.hamSlices, v.hamUsed), portion(v.cheese, v.cheeseSlices, v.cheeseUsed));
  const cream = sum(portion(v.eggs, 60, v.yolks), portion(v.white, v.whiteLb, v.sugarG, lb),
    portion(v.starch, 1, v.starchG, lb), portion(v.milk, 3785.411784, v.milkMl));
  const pastry = cream === null || !v.creamYield || v.vanilla === null ? null : (cream + v.vanilla * 100) / v.creamYield;
  const vacuum = portion(v.roll, v.length, v.cut, 12);
  const bag = v.capacity ? portion(v.bags, v.bagCount, 1, v.capacity) : null;
  const same = (cost: number | null) => ({ wholesale: cost, retail: cost });
  const costs = new Map<string, TierCost>([
    ["cf", same(boxed)], ["dl", same(sum(boxed, dulce))], ["cp", same(sum(boxed, pastry))],
    ["jq", same(sum(boxed, savory))], ["cz", { wholesale: sum(classic, bag), retail: sum(classic, vacuum) }],
  ]);
  return { costs, cream, syrup, boxed, classic };
}

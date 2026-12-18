import { useState } from "react";
import { fields, keys, validCost, validValues, type BaseCost, type CostKey, type CostProfile, type productCosts } from "@/lib/productCosts";
import styles from "./Profitability.module.css";

const groups: [string, CostKey[]][] = [
  ["Almíbar", ["white", "whiteLb", "brown", "brownLb", "whiteG", "brownG", "syrupYield"]],
  ["Dulce de leche", ["dulce", "weight", "portion"]],
  ["Crema pastelera", ["eggs", "milk", "starch", "yolks", "sugarG", "starchG", "milkMl", "creamYield", "vanilla"]],
  ["Jamón y queso", ["ham", "hamSlices", "hamUsed", "cheese", "cheeseSlices", "cheeseUsed"]],
  ["Congeladas · envases", ["bags", "bagCount", "capacity", "roll", "length", "cut"]],
  ["Reparto y punto de equilibrio", ["delivery", "monthly"]],
];
const names: Record<string, string> = { cf: "Clásicas", dl: "Dulce de leche", cp: "Crema pastelera", jq: "Jamón y queso", cz: "Congeladas" };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const amount = (cents: number | null, multiplier = 1) => cents === null ? "Pendiente" : usd.format(cents * multiplier / 100);
function parse(key: CostKey, raw: string) {
  const text = raw.trim().replace(",", ".");
  const n = Number(text);
  return /^([0-9]+([.][0-9]*)?|[.][0-9]+)$/.test(text) && validCost(key, n) ? n : null;
}

function RouteCalculator({ deliveries, apply }: { deliveries: number; apply: (value: number) => void }) {
  const [inputs, setInputs] = useState(["", "", "", ""]);
  const [miles, mpg, gas, extra] = inputs.map(s => /^\d+([.,]\d+)?$/.test(s.trim()) ? Number(s.replace(",", ".")) : NaN);
  const cents = Math.round((miles / mpg * gas + extra) * 100);
  const average = Math.round(cents / deliveries);
  const ready = deliveries > 0 && mpg > 0 && gas > 0 && miles > 0 && validCost("delivery", average / 100);
  return <details>
    <summary>Estimar el reparto en auto</summary>
    <p>Suma las rutas de los {deliveries} envíos del período con la vuelta. Cuenta cada recorrido una vez, aunque lleves varios pedidos.</p>
    <div className={styles.fields}>
      {["Millas totales", "Millas por galón", "Gasolina · USD por galón", "Peajes, estacionamiento y desgaste · USD"].map((label, i) =>
        <label key={label}>{label}<input inputMode="decimal" value={inputs[i]} placeholder={i === 3 ? "0 si no hubo" : "Pendiente"}
          onChange={e => setInputs(inputs.map((s, j) => j === i ? e.target.value : s))} /></label>)}
    </div>
    {ready && <><p>Rutas · {amount(cents)} en total. Promedio redondeado · {amount(average)} por envío.</p>
      <button type="button" className="btn" onClick={() => apply(average / 100)}>Usar promedio por pedido</button></>}
  </details>;
}

export default function ProductCostPanel({ profile, change, bases, model, save, deliveries, month }: {
  deliveries: number; month: string;
  profile: CostProfile; change: (next: CostProfile) => void; bases: BaseCost[];
  model: ReturnType<typeof productCosts>; save?: (draft: CostProfile) => Promise<number>;
}) {
  const [saved, setSaved] = useState(profile);
  const [raw, setRaw] = useState<Partial<Record<CostKey, string>>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { values } = profile;
  const dirty = profile !== saved;
  const base = bases.find(b => b.id === profile.base);
  const invalid = (key: CostKey) => (!!raw[key]?.trim() && values[key] === null)
    || (key === "cut" && values.length !== null && values.cut !== null && values.cut > values.length);
  async function loadFile(file: File) {
    setBusy(true);
    try {
      const data: unknown = file.size <= 10000 ? JSON.parse(await file.text()) : null;
      if (!validValues(data)) throw new Error();
      change({ ...profile, values: data });
      setRaw({});
      setMessage("Ficha cargada para revisar. Pulsa Guardar costos para aplicarla.");
    } catch {
      setMessage("No se pudo leer la ficha de costos. Revisa el archivo JSON.");
    } finally { setBusy(false); }
  }
  async function persist() {
    if (!save || busy || !base || keys.some(invalid) || !validValues(values)) return;
    setBusy(true);
    try {
      const next = { ...profile, version: await save(profile) };
      setSaved(next); change(next); setRaw({}); setMessage("Costos guardados en el panel privado.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "No se pudieron guardar los costos.");
    } finally { setBusy(false); }
  }
  return <section className={styles.card} aria-label="Costos por docena">
    <h3>Costo por docena</h3>
    <p>Precios actuales aplicados al mes elegido. Incluye masa, almíbar, relleno y envase prorrateado.</p>
    <dl className={styles.tiers}>
      {[...model.costs].map(([id, cost]) => id === "cz" ?
        <div key={id}><dt>Congeladas · mayorista</dt><dd>{amount(cost.wholesale, 12)}</dd></div> :
        <div key={id}><dt>{names[id]}</dt><dd>{amount(cost.retail, 12)}</dd></div>)}
      <div><dt>Congeladas · particular</dt><dd>{amount(model.costs.get("cz")!.retail, 12)}</dd></div>
    </dl>
    {!base || base.food === null || base.box === null ? <p className={styles.costNote}>Revisa la presentación de masa y caja de 12 piezas.</p> :
      <p>Por docena · Masa {amount(base.food)} · Caja y etiquetas {amount(base.box)} · Almíbar {amount(model.syrup === null || !values.syrupYield ? null : model.syrup / values.syrupYield)}</p>}
    {model.cream !== null && values.vanilla === null && <p className={styles.costNote}>Sin vainilla, la crema cuesta {amount(model.cream)} por tanda{model.boxed !== null && values.creamYield ? " y la docena rellena " + amount(model.boxed + model.cream / values.creamYield, 12) : ""}. Falta añadir la esencia.</p>}
    {values.roll !== null && (!values.length || !values.cut) && <p className={styles.costNote}>Faltan medidas del rollo de vacío. Solo afectan a las congeladas particulares.</p>}
    {dirty && <p role="status" className={styles.costNote}>Simulación con cambios sin guardar.</p>}
    <details><summary>Editar costos y rendimientos</summary>
      <fieldset className={styles.editor} disabled={busy}>
        <label>Presentación de masa con caja y etiquetas
          <select value={profile.base} onChange={e => { change({ ...profile, base: e.target.value }); setMessage(""); }}>
            <option value="">Elegir docena sin relleno ni almíbar</option>
            {bases.map(b => <option value={b.id} key={b.id}>{b.name}</option>)}
          </select>
        </label>
        <p>La masa y la caja se actualizan en Recetas y costos. El almíbar se aplica a todas las variedades. Los campos vacíos quedan pendientes.</p>
        {deliveries > 0 && <RouteCalculator key={month} deliveries={deliveries} apply={delivery => {
          setRaw({ ...raw, delivery: String(delivery) }); setMessage("");
          change({ ...profile, values: { ...values, delivery } });
        }} />}
        {groups.map(([title, list]) => <details key={title}>
          <summary>{title}{list.some(invalid) ? " · Revisar" : list.some(k => values[k] === null) ? " · Pendiente" : ""}</summary>
          {title === "Crema pastelera" && <p>Se cuenta un huevo entero por yema. El costo de la tanda se reparte entre las piezas que rellena.</p>}
          {title.startsWith("Congeladas") && <p>Ziploc para mayoristas y vacío para particulares. Mide el rollo y el corte en la misma unidad.</p>}
          <div className={styles.fields}>{list.map(k => <label key={k}>{fields[k]}
            <input name={k} inputMode="decimal" placeholder="Pendiente" aria-invalid={invalid(k)}
              value={raw[k] ?? values[k] ?? ""} onChange={e => {
                const value = e.target.value;
                setRaw({ ...raw, [k]: value }); setMessage("");
                change({ ...profile, values: { ...values, [k]: parse(k, value) } });
              }} />
            {invalid(k) && <small>{k === "cut" ? "Revisa el corte y el largo total." : "Revisa la cantidad o el precio."}</small>}
          </label>)}</div>
        </details>)}
        {save && <details><summary>Cargar una ficha de costos</summary>
          <label>Archivo de costos · JSON<input type="file" accept=".json,application/json" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void loadFile(file);
          }} /></label>
        </details>}
        <p>Guardar actualiza estas estimaciones para todos los meses. Los pedidos y el libro quedan intactos.</p>
        {save && <button type="button" className="btn btn-primary" disabled={!dirty || !base || keys.some(invalid)} onClick={persist}>{busy ? "Guardando…" : "Guardar costos"}</button>}
        {dirty && <button type="button" className="btn" onClick={() => { change(saved); setMessage(""); setRaw({}); }}>Descartar cambios</button>}
        {message && <p role="status">{message}</p>}
      </fieldset>
    </details>
  </section>;
}

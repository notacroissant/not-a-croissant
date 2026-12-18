"use client";
import ReceiptLink from "./ReceiptLink";
import CostRecipes from "./CostRecipes";
import { demoIngredientCatalog } from "./demo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { AccountingData } from "@/lib/accounting";
import { CONTENT_UNITS, ingredientCost, ingredientHistory, invoiceCostSources, latestIngredientCost, purchaseCostsComplete, type BaseUnit, type ContentUnit, type IngredientData } from "@/lib/ingredientCosts";
import styles from "./accounting.module.css";
const baseLabels = { g: "Peso · gramos", ml: "Volumen · mililitros", unit: "Unidades" };
const dollars = (cents: number, digits = 2) => new Intl.NumberFormat("es-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(cents / 100);
export default function IngredientCosts({ data, demo }: { data: AccountingData; demo: boolean }) {
  const { user } = useAuth();
  const [catalog, setCatalog] = useState<IngredientData>(() => demo ? demoIngredientCatalog() : { ingredients: [], links: [], complete: true });
  const [loading, setLoading] = useState(!demo), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [catalogReady, setCatalogReady] = useState(demo);
  const [name, setName] = useState(""), [baseUnit, setBaseUnit] = useState<BaseUnit>("g"), [selected, setSelected] = useState(""), [ingredientId, setIngredientId] = useState(""), [content, setContent] = useState(""), [contentUnit, setContentUnit] = useState<ContentUnit>("lb"), [confirmed, setConfirmed] = useState(false);
  const [perPackage, setPerPackage] = useState(false);
  const lock = useRef(false);
  const sources = useMemo(() => demo && data.invoiceDrafts?.[0] ? [{ sourceType: "bill" as const, sourceId: "demo-invoice", invoice: data.invoiceDrafts[0].invoice }] : invoiceCostSources(data), [data, demo]);
  const lines = useMemo(() => sources.flatMap(source => source.invoice.items.flatMap((line, lineIndex) => line.kind === "charge" || !line.quantity || !line.amountCents || line.amountCents <= 0 ? [] : [{ key: `${source.sourceType}:${source.sourceId}:${lineIndex}`, source, line, lineIndex }])), [sources]);
  const current = lines.find(l => l.key === selected), ingredient = catalog.ingredients.find(i => i.id === ingredientId);
  const link = current && catalog.links.find(l => l.sourceType === current.source.sourceType && l.sourceId === current.source.sourceId && l.lineIndex === current.lineIndex);
  const api = useCallback(async (body?: Record<string, unknown>) => {
    if (!user) throw new Error("Inicia sesión para gestionar ingredientes.");
    const res = await fetch("/api/admin/accounting/ingredients", { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await res.json(); if (!res.ok) throw new Error(result.error || "No se pudo completar la operación."); return result;
  }, [user]);
  useEffect(() => { if (demo) return; let cancelled = false; void api().then(result => { if (!cancelled) { setCatalog(result); setCatalogReady(true); } }).catch(e => { if (!cancelled) { setError(e.message); setCatalogReady(false); } }).finally(() => { if (!cancelled) setLoading(false); }); return () => { cancelled = true; }; }, [api, demo]);
  async function save(body: Record<string, unknown>) {
    if (lock.current || demo) return false; lock.current = true; setBusy(true); setError(""); setNotice("");
    try { await api(body); setNotice(body.action === "recipe" ? "Receta y rendimiento guardados." : body.action === "create" ? "Ingrediente guardado." : "Guardado. El costo conserva la referencia a la factura."); setConfirmed(false); try { setCatalog(await api()); setCatalogReady(true); } catch { setCatalogReady(false); setError("Se guardó el cambio, pero falta actualizar la lista. Cierra y vuelve a abrir Ingredientes y costos."); } return true; }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar."); return false; }
    finally { lock.current = false; setBusy(false); }
  }
  function choose(value: string) {
    setSelected(value); setConfirmed(false);
    const row = lines.find(l => l.key === value), old = row && catalog.links.find(l => l.sourceType === row.source.sourceType && l.sourceId === row.source.sourceId && l.lineIndex === row.lineIndex);
    setPerPackage(old?.perPackage === true);
    setIngredientId(old?.ingredientId || ""); setContent(old?.ingredientId ? String(old.content) : ""); setContentUnit(old?.ingredientId ? old.contentUnit : "lb");
  }
  let preview: ReturnType<typeof ingredientCost> | null = null, previewError = "";
  if (current && ingredient && content) { try { preview = ingredientCost(current.source.invoice, current.lineIndex, Number(content), contentUnit, ingredient.baseUnit, perPackage); } catch (e) { previewError = (e as Error).message; } }
  const disabled = busy || loading;
  return <div className={styles.form}>
    <p>Vincula las compras registradas con tus ingredientes. El costo usa el importe de la línea y el contenido total comprado.</p>
    <p className={styles.caption}>Costo de compra en USD. No reparte impuestos, envío ni descuentos generales de la factura. No incluye merma, mano de obra ni otros gastos de producción.</p>
    {demo && <p className={styles.demo}>Demostración con una factura ficticia: puedes probar las conversiones. Los cambios se guardan únicamente desde tu panel privado.</p>}
    {loading && <p role="status">Cargando ingredientes…</p>}{error && <p role="alert" className={styles.warning}>{error}</p>}{notice && <p role="status" className={styles.success}>{notice}</p>}
    {catalogReady && !catalog.complete && <p className={styles.warning}>El catálogo supera el límite de esta vista y no se cargó completo. No se pueden confirmar los costos totales. Esto no significa que tu receta no esté guardada.</p>}
    {!purchaseCostsComplete(data) && <p className={styles.warning}>No se ha confirmado la lectura de todas las compras registradas. Actualiza Contabilidad y vuelve a abrir este apartado. No tienes que introducir otra vez la receta.</p>}
    <CostRecipes ingredients={catalog.ingredients} recipes={catalog.recipes || []} links={catalog.links} sources={sources} costsAvailable={catalogReady && catalog.complete && purchaseCostsComplete(data)} disabled={disabled || demo} save={save} />
    <details className={styles.details} open={!catalog.ingredients.length}><summary>Crear ingrediente</summary><form className={styles.form} onSubmit={async e => { e.preventDefault(); if (await save({ action: "create", name, baseUnit })) setName(""); }}><fieldset disabled={disabled}>
      <label>Nombre del ingrediente<input value={name} maxLength={100} required placeholder="Ej.: Harina panadera" onChange={e => setName(e.target.value)} /></label>
      <label>Medida para calcular costos<select value={baseUnit} onChange={e => setBaseUnit(e.target.value as BaseUnit)}>{Object.entries(baseLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <p className={styles.caption}>Elige peso para harina o mantequilla, volumen para leche y unidades para huevos. Peso y volumen no se convierten entre sí.</p><button className="btn" disabled={disabled || demo || !name.trim()}>Crear ingrediente</button>
    </fieldset></form></details>
    <section className={styles.card}><h3>Vincular una compra</h3>{!lines.length ? <p>Primero registra una factura con productos, cantidades e importes. Los borradores y recargos no se usan como ingredientes.</p> : <form className={styles.form} onSubmit={async e => { e.preventDefault(); if (!current || !preview || !confirmed) return; await save({ action: "link", sourceType: current.source.sourceType, sourceId: current.source.sourceId, lineIndex: current.lineIndex, ingredientId, content: Number(content), contentUnit, perPackage, version: link?.version || 0 }); }}><fieldset disabled={disabled}>
      <label>Producto de una factura<select value={selected} onChange={e => choose(e.target.value)} required><option value="">Selecciona una compra</option>{lines.map(l => <option key={l.key} value={l.key}>{l.source.invoice.date} · {l.source.invoice.supplier} · {l.source.invoice.number || "Sin número"} · Línea {l.lineIndex + 1}: {l.line.description}</option>)}</select></label>
      {current && <><p><strong>{current.line.description}</strong><br />Cantidad comprada: {current.line.quantity} {current.line.unit} · Importe: {dollars(current.line.amountCents!)}{current.line.packageSize && <><br />Presentación leída: {current.line.packageSize}</>}</p>{current.source.receiptUrl && <ReceiptLink url={current.source.receiptUrl}>Ver factura original ↗</ReceiptLink>}
      <label>Ingrediente<select value={ingredientId} required onChange={e => { const id = e.target.value, unit = catalog.ingredients.find(i => i.id === id)?.baseUnit; setIngredientId(id); setPerPackage(false); setConfirmed(false); if (unit && CONTENT_UNITS[contentUnit].base !== unit) setContentUnit(unit); }}><option value="">Selecciona un ingrediente</option>{catalog.ingredients.map(i => <option key={i.id} value={i.id}>{i.name} · {i.baseUnit}</option>)}</select></label>
      <div className={styles.twoFields}><label>Contenido de cada unidad comprada<input value={content} type="number" step="any" min="0.000001" max="1000000" required placeholder="Ej.: 50" onChange={e => { setContent(e.target.value); setConfirmed(false); }} /></label><label>Unidad del contenido<select value={contentUnit} onChange={e => { setContentUnit(e.target.value as ContentUnit); setConfirmed(false); }}>{Object.entries(CONTENT_UNITS).map(([key, unit]) => <option value={key} key={key}>{unit.label}</option>)}</select></label></div>
      <p className={styles.caption}>Para 2 bolsas de 50 lb, escribe 50 lb por bolsa. Para una caja con 6 botellas de 1 litro, escribe 6 litros por caja.</p>
      {Number.isSafeInteger(current.line.quantity) && current.line.quantity! > 1 &&
        <label className={styles.check}><input type="checkbox" checked={perPackage} onChange={e => { setPerPackage(e.target.checked); setConfirmed(false); }} />
          El importe corresponde a un solo paquete. Multiplicar por la cantidad solo para calcular costos.</label>}
      {perPackage && preview && <p>Importe para recetas · {dollars(preview.amountCents)}. La factura y el libro se conservan.</p>}
      {previewError && <p role="alert" className={styles.warning}>{previewError}</p>}{preview && ingredient && <p role="status"><strong>{dollars(preview.centsPerBase, 6)} / {ingredient.baseUnit}</strong><br />Contenido comprado: {preview.totalBase.toLocaleString("es-US", { maximumFractionDigits: 3 })} {ingredient.baseUnit}</p>}
      <label className={styles.check}><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} required />Confirmé el ingrediente y el contenido de cada unidad con el original</label>
      <button className="btn btn-primary" disabled={disabled || demo || !preview || !confirmed}>{busy ? "Guardando…" : link?.ingredientId ? "Actualizar vínculo y costo" : "Vincular compra"}</button>
      {link?.ingredientId && <button type="button" className={styles.link} disabled={disabled} onClick={() => void save({ action: "link", sourceType: current.source.sourceType, sourceId: current.source.sourceId, lineIndex: current.lineIndex, ingredientId: null, version: link.version })}>Quitar vínculo de esta compra</button>}</>}
    </fieldset></form>}</section>
    <section><h3>Costos por ingrediente</h3>{!catalog.ingredients.length && <p>Crea tu primer ingrediente para empezar.</p>}{catalog.ingredients.map(i => { const history = ingredientHistory(i, catalog.links, sources), latest = latestIngredientCost(history); return <details className={styles.details} key={i.id}><summary>{i.name} · {latest ? `${dollars(latest.centsPerBase, 6)} / ${i.baseUnit}` : "Sin compra vinculada"}</summary>{latest && <p>Costo de la última fecha de compra vinculada: {latest.date}.{latest.purchases.length > 1 ? " Promedio ponderado de las compras de ese día." : ""}</p>}{history.map(h => <div className={styles.issue} key={h.link.id}><div><strong>{dollars(h.centsPerBase, 6)} / {i.baseUnit}</strong><small>{h.source.invoice.date} · {h.source.invoice.supplier} · {h.source.invoice.number || "Sin número"}<br />{h.source.invoice.items[h.link.lineIndex].quantity} × {h.link.content} {CONTENT_UNITS[h.link.contentUnit].label} · {dollars(h.amountCents)}{h.link.perPackage && " · precio por paquete aplicado"}</small></div><button className={styles.link} onClick={() => choose(`${h.source.sourceType}:${h.source.sourceId}:${h.link.lineIndex}`)}>Editar vínculo</button></div>)}</details>; })}</section>
  </div>;
}

"use client";
import { useMemo, useState } from "react";
import type { Ingredient, IngredientLink, CostSource } from "@/lib/ingredientCosts";
import { recipeCost, validateCostRecipe, type CostRecipe, type CostRecipeLine } from "@/lib/costRecipes";
import styles from "./accounting.module.css";
const money = (cents: number) => new Intl.NumberFormat("es-US", { style: "currency", currency: "USD" }).format(cents / 100);
const unitLabels = { g: "g", ml: "ml", unit: "unidad" };
export default function CostRecipes({ ingredients, recipes, links, sources, costsAvailable, disabled, save }: { ingredients: Ingredient[]; recipes: CostRecipe[]; links: IngredientLink[]; sources: CostSource[]; costsAvailable: boolean; disabled: boolean; save: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [editing, setEditing] = useState<CostRecipe | null>(null);
  const costs = useMemo(() => recipes.map(recipe => recipeCost(recipe, ingredients, links, sources, costsAvailable)), [recipes, ingredients, links, sources, costsAvailable]);
  return <section className={styles.card}><h3>Recetas y costos</h3><p className={styles.caption}>Costo de ingredientes según las compras vinculadas de la última fecha disponible. Si hay varias ese día, se usa su precio medio ponderado por cantidad comprada.</p>
    {recipes.map((recipe, index) => {
      const cost = costs[index];
      return <article className={styles.recipeCost} key={recipe.id} aria-label={`Costo de ${recipe.name}`}>
        <div className={styles.cardTitle}><div><h4>{recipe.name}</h4><span className={styles.caption}>Receta guardada · {recipe.yieldUnits} piezas vendibles por tanda</span></div><span className={styles.badge}>{cost.complete ? "Costo calculado" : "Costo pendiente"}</span></div>
        <div className={styles.recipeMetrics}>
          <div><span>Por medialuna</span><strong>{cost.unitCents === null ? "—" : money(cost.unitCents)}</strong></div>
          <div><span>Por docena · 12 piezas</span><strong>{cost.dozenCents === null ? "—" : money(cost.dozenCents)}</strong></div>
          <div><span>Por masa completa</span><strong>{cost.batchCents === null ? "—" : money(cost.batchCents)}</strong><small>Una tanda de {recipe.yieldUnits} piezas</small></div>
        </div>
        {!cost.complete && <div className={styles.warning} role="status"><strong>La receta está guardada; falta completar el cálculo.</strong>
          {!costsAvailable && <p>Primero hay que cargar todos los ingredientes y compras. Los totales quedan pendientes para no mostrar un importe parcial como completo.</p>}
          {!cost.validYield && <p>Revisa cuántas piezas vendibles rinde la masa.</p>}
          {cost.lines.some(l => l.issue) && <ul>{cost.lines.map((line, n) => line.issue && <li key={n}>{line.name}{line.line.note ? ` (${line.line.note})` : ""}: {line.issue}</li>)}</ul>}
          {costsAvailable && cost.lines.some(l => l.costCents !== null) && <p>Subtotal de ingredientes calculados: {money(cost.knownCents)} por masa. No es el total.</p>}
        </div>}
        <p className={styles.caption}>Solo ingredientes incluidos en esta receta, con su rendimiento guardado. No añade automáticamente almíbar, rellenos, envases, mano de obra, energía ni otros gastos. No reparte impuestos, envío ni descuentos generales de las facturas.</p>
        <details className={styles.details}><summary>Desglose de ingredientes</summary><div className={styles.tableWrap}><table><thead><tr><th>Ingrediente</th><th>Cantidad</th><th>Costo en la masa</th></tr></thead><tbody>{cost.lines.map((row, n) => <tr key={n}><td>{row.name}{row.line.note && <small>{row.line.note}</small>}{row.price && <small>Compra: {row.price.date} · {row.price.purchases.map(p => p.source.invoice.supplier).filter((s, i, all) => all.indexOf(s) === i).join(", ")}</small>}</td><td>{row.line.quantity} {unitLabels[row.line.unit]}{row.line.conversion && <small>1 {unitLabels[row.line.conversion.baseUnit]} = {row.line.conversion.recipeUnitsPerBaseUnit} {unitLabels[row.line.unit]}</small>}</td><td>{row.costCents === null ? row.issue : money(row.costCents)}</td></tr>)}</tbody></table></div></details>
        <button type="button" className="btn" disabled={disabled} onClick={() => setEditing(recipe)}>Editar receta y equivalencias</button>
      </article>;
    })}
    {!editing && <button type="button" className="btn" disabled={disabled || !ingredients.length || recipes.length >= 100} onClick={() => setEditing({ id: crypto.randomUUID(), name: "", yieldUnits: 1, version: 0, lines: [{ ingredientId: "", quantity: 0, unit: "g", note: "" }] })}>Nueva receta</button>}
    {editing && <RecipeEditor key={editing.id + ":" + editing.version} recipe={editing} ingredients={ingredients} disabled={disabled} save={save} close={() => setEditing(null)} />}
  </section>;
}
function RecipeEditor({ recipe, ingredients, disabled, save, close }: { recipe: CostRecipe; ingredients: Ingredient[]; disabled: boolean; save: (body: Record<string, unknown>) => Promise<boolean>; close: () => void }) {
  const [name, setName] = useState(recipe.name), [yieldUnits, setYield] = useState(String(recipe.yieldUnits)), [lines, setLines] = useState(recipe.lines.map(l => ({ ...l, quantityText: l.quantity ? String(l.quantity) : "", conversionText: l.conversion ? String(l.conversion.recipeUnitsPerBaseUnit) : "" }))), [error, setError] = useState("");
  const update = (index: number, patch: Partial<(typeof lines)[number]>) => setLines(prev => prev.map((line, n) => n === index ? { ...line, ...patch } : line));
  return <form className={styles.form} onSubmit={async e => { e.preventDefault(); setError(""); const body = { action: "recipe", id: recipe.id, version: recipe.version, name, yieldUnits: Number(yieldUnits), lines: lines.map(({ quantityText, conversionText, conversion: _previous, ...line }) => { const baseUnit = ingredients.find(i => i.id === line.ingredientId)?.baseUnit; return { ...line, quantity: Number(quantityText), ...(baseUnit && baseUnit !== line.unit && conversionText.trim() ? { conversion: { baseUnit, recipeUnitsPerBaseUnit: Number(conversionText) } } : {}) }; }) }; try { validateCostRecipe(body); } catch (e) { setError((e as Error).message); return; } if (await save(body)) close(); }}><fieldset disabled={disabled}>
    <label>Nombre de la receta<input value={name} maxLength={100} required onChange={e => setName(e.target.value)} /></label>
    <label>Piezas vendibles por tanda<input value={yieldUnits} type="number" min="1" max="100000" step="1" required onChange={e => setYield(e.target.value)} /></label>
    {lines.map((line, n) => <div className={styles.invoiceItem} key={n}><strong>Línea {n + 1}</strong><label>Ingrediente {n + 1}<select value={line.ingredientId} required onChange={e => update(n, { ingredientId: e.target.value, conversionText: "" })}><option value="">Selecciona un ingrediente</option>{ingredients.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
      <label>Cantidad {n + 1}<input value={line.quantityText} type="number" min="0.000001" max="1000000" step="any" required onChange={e => update(n, { quantityText: e.target.value })} /></label>
      <label>Unidad {n + 1}<select value={line.unit} onChange={e => update(n, { unit: e.target.value as CostRecipeLine["unit"], conversionText: "" })}><option value="g">gramos</option><option value="ml">mililitros</option><option value="unit">unidades</option></select></label>
      {(() => { const ingredient = ingredients.find(i => i.id === line.ingredientId); return ingredient && ingredient.baseUnit !== line.unit ? <div className={styles.form}><label>Equivalencia {n + 1}: 1 {unitLabels[ingredient.baseUnit]} de {ingredient.name} equivale a…<input type="number" min="0.000001" max="1000000" step="any" value={line.conversionText} onChange={e => update(n, { conversionText: e.target.value })} /></label><p className={styles.caption}>…{unitLabels[line.unit]} utilizables en la receta. Introduce una equivalencia medida o verificada; para huevo en gramos, usa el peso sin cáscara. Si la dejas vacía, la receta se guarda pero el costo queda pendiente.</p></div> : null; })()}
      <label>Uso {n + 1}<input value={line.note} maxLength={100} placeholder="Ej.: en masa o laminado" onChange={e => update(n, { note: e.target.value })} /></label><button type="button" className={styles.link} disabled={lines.length <= 1} onClick={() => setLines(prev => prev.filter((_, index) => n !== index))}>Quitar línea {n + 1}</button></div>)}
    <button type="button" className="btn" disabled={lines.length >= 100} onClick={() => setLines(prev => [...prev, { ingredientId: "", quantity: 0, quantityText: "", conversionText: "", unit: "g", note: "" }])}>Añadir ingrediente a la receta</button>
    {error && <p className={styles.warning} role="alert">{error}</p>}<button className="btn btn-primary">Guardar receta</button><button type="button" className={styles.link} onClick={close}>Cancelar edición</button>
  </fieldset></form>;
}

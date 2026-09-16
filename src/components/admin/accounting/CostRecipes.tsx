"use client";
import { useState } from "react";
import type { Ingredient } from "@/lib/ingredientCosts";
import { validateCostRecipe, type CostRecipe, type CostRecipeLine } from "@/lib/costRecipes";
import styles from "./accounting.module.css";
export default function CostRecipes({ ingredients, recipes, disabled, save }: { ingredients: Ingredient[]; recipes: CostRecipe[]; disabled: boolean; save: (body: Record<string, unknown>) => Promise<boolean> }) {
  const [editing, setEditing] = useState<CostRecipe | null>(null);
  return <section className={styles.card}><h3>Recetas y rendimiento</h3><p className={styles.caption}>Guarda las cantidades tal como las pesas y las piezas vendibles por tanda. Las unidades de la receta pueden diferir de las de compra; no se convierten automáticamente peso, volumen y huevos enteros.</p>
    {recipes.map(recipe => <details className={styles.details} key={recipe.id}><summary>{recipe.name} · {recipe.yieldUnits} piezas por tanda</summary><div className={styles.tableWrap}><table><thead><tr><th>Ingrediente</th><th>Cantidad</th><th>Uso</th></tr></thead><tbody>{recipe.lines.map((line, n) => <tr key={n}><td>{ingredients.find(i => i.id === line.ingredientId)?.name || "Ingrediente no disponible"}</td><td>{line.quantity} {line.unit}</td><td>{line.note}</td></tr>)}</tbody></table></div><button type="button" className="btn" disabled={disabled} onClick={() => setEditing(recipe)}>Editar receta</button></details>)}
    {!editing && <button type="button" className="btn" disabled={disabled || !ingredients.length || recipes.length >= 100} onClick={() => setEditing({ id: crypto.randomUUID(), name: "", yieldUnits: 1, version: 0, lines: [{ ingredientId: "", quantity: 0, unit: "g", note: "" }] })}>Nueva receta</button>}
    {editing && <RecipeEditor key={editing.id + ":" + editing.version} recipe={editing} ingredients={ingredients} disabled={disabled} save={save} close={() => setEditing(null)} />}
  </section>;
}
function RecipeEditor({ recipe, ingredients, disabled, save, close }: { recipe: CostRecipe; ingredients: Ingredient[]; disabled: boolean; save: (body: Record<string, unknown>) => Promise<boolean>; close: () => void }) {
  const [name, setName] = useState(recipe.name), [yieldUnits, setYield] = useState(String(recipe.yieldUnits)), [lines, setLines] = useState(recipe.lines.map(l => ({ ...l, quantityText: l.quantity ? String(l.quantity) : "" }))), [error, setError] = useState("");
  const update = (index: number, patch: Partial<(typeof lines)[number]>) => setLines(prev => prev.map((line, n) => n === index ? { ...line, ...patch } : line));
  return <form className={styles.form} onSubmit={async e => { e.preventDefault(); setError(""); const body = { action: "recipe", id: recipe.id, version: recipe.version, name, yieldUnits: Number(yieldUnits), lines: lines.map(({ quantityText, ...line }) => ({ ...line, quantity: Number(quantityText) })) }; try { validateCostRecipe(body); } catch (e) { setError((e as Error).message); return; } if (await save(body)) close(); }}><fieldset disabled={disabled}>
    <label>Nombre de la receta<input value={name} maxLength={100} required onChange={e => setName(e.target.value)} /></label>
    <label>Piezas vendibles por tanda<input value={yieldUnits} type="number" min="1" max="100000" step="1" required onChange={e => setYield(e.target.value)} /></label>
    {lines.map((line, n) => <div className={styles.invoiceItem} key={n}><strong>Línea {n + 1}</strong><label>Ingrediente {n + 1}<select value={line.ingredientId} required onChange={e => update(n, { ingredientId: e.target.value })}><option value="">Selecciona un ingrediente</option>{ingredients.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
      <label>Cantidad {n + 1}<input value={line.quantityText} type="number" min="0.000001" max="1000000" step="any" required onChange={e => update(n, { quantityText: e.target.value })} /></label>
      <label>Unidad {n + 1}<select value={line.unit} onChange={e => update(n, { unit: e.target.value as CostRecipeLine["unit"] })}><option value="g">gramos</option><option value="ml">mililitros</option><option value="unit">unidades</option></select></label>
      <label>Uso {n + 1}<input value={line.note} maxLength={100} placeholder="Ej.: en masa o laminado" onChange={e => update(n, { note: e.target.value })} /></label><button type="button" className={styles.link} disabled={lines.length <= 1} onClick={() => setLines(prev => prev.filter((_, index) => n !== index))}>Quitar línea {n + 1}</button></div>)}
    <button type="button" className="btn" disabled={lines.length >= 100} onClick={() => setLines(prev => [...prev, { ingredientId: "", quantity: 0, quantityText: "", unit: "g", note: "" }])}>Añadir ingrediente a la receta</button>
    {error && <p className={styles.warning} role="alert">{error}</p>}<button className="btn btn-primary">Guardar receta</button><button type="button" className={styles.link} onClick={close}>Cancelar edición</button>
  </fieldset></form>;
}

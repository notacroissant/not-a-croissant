'use client';
import { useState } from 'react';
import type { CostRecipe } from '@/lib/costRecipes';
import { validatePackagingPresentation, type PackagingMaterial, type PackagingPresentation, type PackagingUse } from '@/lib/packagingCosts';
import type { PackagingSave } from './PackagingPurchases';
import styles from './accounting.module.css';
export default function PackagingPresentationForm({ initial, recipes, materials, disabled, save, onClose }: { initial?: PackagingPresentation; recipes: CostRecipe[]; materials: PackagingMaterial[]; disabled: boolean; save: PackagingSave; onClose: () => void }) {
  const [id] = useState(() => initial?.id || crypto.randomUUID());
  const [name, setName] = useState(initial?.name || ''), [recipeId, setRecipeId] = useState(initial?.recipeId || ''), [pieces, setPieces] = useState(String(initial?.pieces || 12)), [error, setError] = useState('');
  const [lines, setLines] = useState(() => initial?.lines.map(l => ({ ...l, quantity: String(l.quantity) })) || [{ materialId: '', quantity: '1', per: 'presentation' as PackagingUse['per'] }]);
  function change(index: number, patch: Partial<(typeof lines)[number]>) { setLines(previous => previous.map((line, n) => n === index ? { ...line, ...patch } : line)); }
  return <form className={styles.form} aria-label="Presentación de packaging" onSubmit={async e => {
    e.preventDefault(); setError('');
    const body = { name, recipeId, pieces: Number(pieces), lines: lines.map(l => ({ ...l, quantity: Number(l.quantity) })) };
    try { validatePackagingPresentation(body); } catch (e) { setError((e as Error).message); return; }
    if (await save({ action: 'presentation', id, version: initial?.version || 0, ...body })) onClose();
  }}><fieldset disabled={disabled}>
    <label>Nombre de la presentación<input required maxLength={100} value={name} placeholder="Ej.: Caja de docena" onChange={e => setName(e.target.value)} /></label>
    <div className={styles.twoFields}>
      <label>Receta para esta presentación<select required value={recipeId} onChange={e => setRecipeId(e.target.value)}><option value="">Selecciona una receta guardada</option>{recipes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>Medialunas por presentación<input type="number" required min="1" max="1000" step="1" value={pieces} onChange={e => setPieces(e.target.value)} /></label>
    </div>
    <p className={styles.caption}>Para una docena usa 12 piezas, una caja y un sticker por presentación. Para una bolsa individual usa 1 pieza. Cada presentación conserva su propio packaging.</p>
    {lines.map((line, i) => <div className={styles.invoiceItem} key={i}>
      <label>Material {i + 1}<select required value={line.materialId} onChange={e => change(i, { materialId: e.target.value })}><option value="">Selecciona un material</option>{materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <div className={styles.twoFields}>
        <label>Cantidad de material {i + 1}<input type="number" step="any" required min="0.000001" max="1000000" value={line.quantity} onChange={e => change(i, { quantity: e.target.value })} /></label>
        <label>Consumo de material {i + 1}<select value={line.per} onChange={e => change(i, { per: e.target.value as PackagingUse['per'] })}><option value="presentation">Por presentación completa</option><option value="piece">Por cada medialuna</option></select></label>
      </div>
      <button type="button" className={styles.link} onClick={() => setLines(prev => prev.filter((_, n) => i !== n))}>Quitar material {i + 1}</button>
    </div>)}
    <button type="button" className="btn" disabled={lines.length >= 50} onClick={() => setLines(prev => [...prev, { materialId: '', quantity: '1', per: 'presentation' }])}>Añadir material a presentación</button>
    {error && <p role="alert" className={styles.warning}>{error}</p>}
    <button className="btn btn-primary" disabled={disabled || !lines.length}>Guardar presentación</button>
    <button type="button" className={styles.link} onClick={onClose}>Cancelar presentación</button>
  </fieldset></form>;
}

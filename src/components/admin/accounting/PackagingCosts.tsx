'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import type { CostRecipe } from '@/lib/costRecipes';
import type { CostSource, Ingredient, IngredientLink } from '@/lib/ingredientCosts';
import { emptyPackaging, presentationCost, type PackagingData, type PackagingPresentation } from '@/lib/packagingCosts';
import PackagingPurchases, { packagingDollars } from './PackagingPurchases';
import PackagingPresentationForm from './PackagingPresentationForm';
import styles from './accounting.module.css';
type Props = { recipes: CostRecipe[]; ingredients: Ingredient[]; ingredientLinks: IngredientLink[]; sources: CostSource[]; costsAvailable: boolean; disabled: boolean; demo: boolean };
export default function PackagingCosts(props: Props) {
  const [open, setOpen] = useState(false);
  return <section className={styles.card}>
    <button type="button" className="btn" aria-expanded={open} disabled={props.disabled} onClick={() => setOpen(!open)}>Packaging y costo final</button>
    <p className={styles.caption}>Cajas, stickers, bolsas y papel. Calcula ingredientes + packaging según cómo vendes las medialunas.</p>
    {open && <PackagingWorkspace {...props} />}
  </section>;
}
function PackagingWorkspace({ recipes, ingredients, ingredientLinks, sources, costsAvailable, disabled, demo }: Props) {
  const { user } = useAuth();
  const [catalog, setCatalog] = useState<PackagingData>(emptyPackaging), [ready, setReady] = useState(demo), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<PackagingPresentation | 'new' | null>(null);
  const lock = useRef(false), mounted = useRef(true);
  const api = useCallback(async (body?: Record<string, unknown>) => {
    if (!user) throw new Error('Inicia sesión para gestionar packaging.');
    const res = await fetch('/api/admin/accounting/packaging', { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await res.json(); if (!res.ok) throw new Error(result.error || 'No se pudo completar la operación.');
    if (!body && (!Array.isArray(result.materials) || !Array.isArray(result.links) || !Array.isArray(result.presentations) || typeof result.complete !== 'boolean')) throw new Error('No se pudo confirmar la lectura del catálogo de packaging.');
    return result;
  }, [user]);
  useEffect(() => { mounted.current = true; if (demo) return () => { mounted.current = false; }; let cancelled = false;
    setReady(false); void api().then(result => { if (!cancelled) { setCatalog(result); setReady(true); } }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; mounted.current = false; };
  }, [api, demo]);
  async function refresh() {
    if (lock.current || demo) return; lock.current = true; setBusy(true); setError(''); setReady(false); setEditor(null);
    try { const next = await api(); if (mounted.current) { setCatalog(next); setReady(true); } }
    catch (e) { if (mounted.current) setError((e as Error).message); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function save(body: Record<string, unknown>): Promise<boolean> {
    if (lock.current || demo || !ready || disabled) return false; lock.current = true; setBusy(true); setError(''); setNotice('');
    try {
      await api(body); if (!mounted.current) return true;
      setNotice(body.action === 'manual-cost' ? 'Costo manual guardado sin factura. Solo actualiza el cálculo; no se registró ningún gasto contable.' : body.action === 'clear-manual-cost' ? 'Referencia manual quitada. No se modificaron facturas ni gastos.' : 'Packaging guardado. El cálculo se actualiza con los costos disponibles.'); setReady(false);
      try { const next = await api(); if (mounted.current) { setCatalog(next); setReady(true); } }
      catch { if (mounted.current) setError('El cambio se guardó, pero no se pudo actualizar el catálogo. Pulsa Actualizar packaging; no vuelvas a registrar la factura ni el costo manual.'); }
      return true;
    } catch (e) { if (mounted.current) setError((e as Error).message); return false; }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const blocked = disabled || busy || !ready || !catalog.complete || demo;
  return <div className={styles.form}>
    <p>Vincula una factura de <strong>Envases y embalaje</strong> o añade un costo manual sin factura. Define después cuántos materiales utiliza cada presentación. No modifica las recetas ni registra un segundo gasto.</p>
    {demo && <p className={styles.demo}>El packaging se configura desde tu panel privado. No se guardan materiales en la demostración.</p>}
    {!ready && !error && <p role="status">Cargando packaging…</p>}
    {error && <p role="alert" className={styles.warning}>{error}</p>}{notice && <p role="status" className={styles.success}>{notice}</p>}
    <button type="button" className={styles.link} disabled={busy || demo} onClick={() => void refresh()}>Actualizar packaging</button>
    {ready && !catalog.complete && <p className={styles.warning}>No se cargó el catálogo completo. No se pueden confirmar los costos.</p>}
    <PackagingPurchases catalog={catalog} sources={sources} ingredientLinks={ingredientLinks} disabled={blocked} save={save} />
    <section><h3>3. Presentaciones y costo directo</h3>
      {!recipes.length && <p>Guarda primero la receta y su rendimiento en el apartado de ingredientes.</p>}
      {!catalog.materials.length && <p>Crea tus materiales y añade su costo por factura o manualmente antes de configurar la caja o bolsa de venta.</p>}
      <button type="button" className="btn" disabled={blocked || !recipes.length || !catalog.materials.length} onClick={() => setEditor('new')}>Crear presentación</button>
      {editor && <PackagingPresentationForm key={editor === 'new' ? 'new' : editor.id} initial={editor === 'new' ? undefined : editor} materials={catalog.materials} recipes={recipes} disabled={blocked} save={save} onClose={() => setEditor(null)} />}
      {catalog.presentations.map(p => {
        const cost = presentationCost(p, catalog, recipes, ingredients, ingredientLinks, sources, ready && costsAvailable);
        return <section className={styles.card} key={p.id} aria-label={`Costo de ${p.name}`}>
          <h4>{p.name} · {p.pieces} {p.pieces === 1 ? 'pieza' : 'piezas'}</h4>
          <p className={styles.caption}>Receta: {recipes.find(r => r.id === p.recipeId)?.name || 'No disponible'}</p>
          {!cost.complete && <p className={styles.warning}>Costo directo pendiente. Revisa la receta, los costos de materiales y la lectura de los catálogos. Los costos faltantes no se cuentan como cero.</p>}
          {cost.lines.some(l => l.price?.source === 'manual') && <p className={styles.caption}>Incluye costos manuales de packaging sin factura, indicados por ti.</p>}
          <div className={styles.tableWrap}><table><thead><tr><th>Concepto</th><th>Por presentación</th><th>Por medialuna</th></tr></thead><tbody>
            <tr><td>Ingredientes</td><td>{packagingDollars(cost.foodCents)}</td><td>{packagingDollars(cost.foodCents === null ? null : cost.foodCents / p.pieces, 4)}</td></tr>
            <tr><td>Packaging</td><td>{packagingDollars(cost.packagingCents)}</td><td>{packagingDollars(cost.packagingCents === null ? null : cost.packagingCents / p.pieces, 4)}</td></tr>
            <tr><th>Costo directo</th><td><strong>{packagingDollars(cost.totalCents)}</strong></td><td><strong>{packagingDollars(cost.unitCents, 4)}</strong></td></tr>
          </tbody></table></div>
          <p><strong>Por docena: {packagingDollars(cost.dozenCents)}</strong></p>
          <p className={styles.caption}>La docena se prorratea usando esta presentación; no redondea a cajas enteras. El costo de la masa sigue mostrando solo ingredientes. Este cálculo no cambia el precio de venta.</p>
          <details className={styles.details}><summary>Detalle del packaging</summary>{cost.lines.map((l, n) => <p key={n}>{l.name}: {l.line.quantity} {l.line.per === 'piece' ? 'por medialuna' : 'por presentación'} · {packagingDollars(l.costCents, 4)}{l.issue && <span> · {l.issue}</span>}{l.price && <small> · {l.price.source === 'manual' ? 'Sin factura · referencia manual de' : 'Compra de'} {l.price.date}</small>}</p>)}</details>
          <button type="button" className={styles.link} disabled={blocked} onClick={() => setEditor(p)}>Editar presentación {p.name}</button>
        </section>;
      })}
    </section>
    <p className={styles.caption}>Costo directo = ingredientes + packaging. Las facturas usan sus importes de línea, sin repartir impuestos, envío ni descuentos generales. Los costos manuales reparten exactamente el total que indiques. No incluye mano de obra, energía, merma u otros gastos de producción.</p>
  </div>;
}

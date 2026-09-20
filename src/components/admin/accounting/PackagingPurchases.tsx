'use client';
import { useState } from 'react';
import type { CostSource, IngredientLink } from '@/lib/ingredientCosts';
import { packagingPurchaseCost, packagingHistory, latestPackagingCost, type PackagingData } from '@/lib/packagingCosts';
import styles from './accounting.module.css';
export const packagingDollars = (c: number | null, digits = 2) => c === null ? 'Pendiente' : new Intl.NumberFormat('es-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(c / 100);
export type PackagingSave = (body: Record<string, unknown>) => Promise<boolean>;
export default function PackagingPurchases({ catalog, sources, ingredientLinks, disabled, save }: { catalog: PackagingData; sources: CostSource[]; ingredientLinks: IngredientLink[]; disabled: boolean; save: PackagingSave }) {
  const [name, setName] = useState(''), [selected, setSelected] = useState(''), [materialId, setMaterialId] = useState(''), [units, setUnits] = useState(''), [confirmed, setConfirmed] = useState(false);
  const rows = sources.flatMap(source => source.invoice.items.flatMap((line, lineIndex) => line.kind === 'charge' || !line.quantity || !line.amountCents || line.amountCents <= 0 ? [] : [{ key: `${source.sourceType}:${source.sourceId}:${lineIndex}`, source, line, lineIndex }]));
  const current = rows.find(r => r.key === selected);
  const link = current && catalog.links.find(l => l.sourceType === current.source.sourceType && l.sourceId === current.source.sourceId && l.lineIndex === current.lineIndex);
  const usedAsIngredient = current && ingredientLinks.some(l => l.ingredientId && l.sourceType === current.source.sourceType && l.sourceId === current.source.sourceId && l.lineIndex === current.lineIndex);
  function choose(key: string) {
    setSelected(key); setConfirmed(false);
    const row = rows.find(r => r.key === key), old = row && catalog.links.find(l => l.sourceType === row.source.sourceType && l.sourceId === row.source.sourceId && l.lineIndex === row.lineIndex);
    setMaterialId(old?.materialId || ''); setUnits(old?.materialId ? String(old.unitsPerPurchaseUnit) : '');
  }
  let preview: ReturnType<typeof packagingPurchaseCost> | null = null, issue = '';
  if (current && units) { try { preview = packagingPurchaseCost(current.source.invoice, current.lineIndex, Number(units)); } catch (e) { issue = (e as Error).message; } }
  return <>
    <details className={styles.details} open={!catalog.materials.length}><summary>1. Materiales de packaging</summary>
      <form className={styles.form} onSubmit={async e => { e.preventDefault(); if (await save({ action: 'material', name })) setName(''); }}><fieldset disabled={disabled}>
        <label>Nombre del material<input value={name} required maxLength={100} placeholder="Ej.: Caja de docena, sticker, bolsa" onChange={e => setName(e.target.value)} /></label>
        <button className="btn" disabled={disabled || !name.trim()}>Crear material</button>
      </fieldset></form>
      {catalog.materials.map(m => { const history = packagingHistory(m.id, catalog.links, sources), price = latestPackagingCost(history); return <details className={styles.details} key={m.id}><summary>{m.name} · {price ? `${packagingDollars(price.centsPerUnit, 6)} / unidad` : 'Sin compra vinculada'}</summary>
        {price && <p>Última fecha de compra: {price.date}. {price.purchases.length > 1 && 'Promedio ponderado de las compras de ese día.'}</p>}
        {history.map(h => <div className={styles.issue} key={h.link.id}><span>{h.source.invoice.supplier} · {h.source.invoice.number || 'Sin número'} · {h.source.invoice.date}<br />{h.units} unidades · {packagingDollars(h.amountCents)}</span><button type="button" className={styles.link} disabled={disabled} onClick={() => choose(`${h.source.sourceType}:${h.source.sourceId}:${h.link.lineIndex}`)}>Editar compra de {m.name}</button></div>)}
      </details>; })}
    </details>
    <section className={styles.card}><h3>2. Vincular factura de packaging</h3>
      {!rows.length ? <p>Guarda primero la factura en Contabilidad, con categoría Envases y embalaje y sus productos, cantidades e importes. Los borradores no se usan para calcular costos.</p> : <form className={styles.form} onSubmit={async e => { e.preventDefault(); if (!current || !preview || !confirmed || !materialId || usedAsIngredient) return; if (await save({ action: 'link', sourceType: current.source.sourceType, sourceId: current.source.sourceId, lineIndex: current.lineIndex, materialId, unitsPerPurchaseUnit: Number(units), version: link?.version || 0 })) setConfirmed(false); }}><fieldset disabled={disabled}>
        <label>Producto de factura para packaging<select value={selected} required onChange={e => choose(e.target.value)}><option value="">Selecciona una compra registrada</option>{rows.map(r => <option key={r.key} value={r.key}>{r.source.invoice.date} · {r.source.invoice.supplier} · {r.source.invoice.number || 'Sin número'} · {r.line.description}</option>)}</select></label>
        {current && <>
          <p><strong>{current.line.description}</strong><br />Cantidad en factura: {current.line.quantity} {current.line.unit} · Importe: {packagingDollars(current.line.amountCents)}</p>
          {current.source.receiptUrl && <a href={current.source.receiptUrl} target="_blank" rel="noopener noreferrer">Ver factura original ↗</a>}
          {usedAsIngredient && <p role="alert" className={styles.warning}>Esta línea está vinculada a un ingrediente. Quita ese vínculo para usarla como packaging sin duplicar su costo.</p>}
          <label>Material de packaging<select value={materialId} required onChange={e => { setMaterialId(e.target.value); setConfirmed(false); }}><option value="">Selecciona un material</option>{catalog.materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <label>Unidades de material por cada unidad comprada<input type="number" step="1" min="1" max="1000000" required value={units} placeholder="Ej.: 250" onChange={e => { setUnits(e.target.value); setConfirmed(false); }} /></label>
          <p className={styles.caption}>Si compraste 1 paquete de 250 cajas, escribe 250. Si la factura ya indica 250 cajas individuales, escribe 1. Para stickers en rollo, indica cuántos stickers contiene cada rollo.</p>
          {issue && <p role="alert" className={styles.warning}>{issue}</p>}
          {preview && <p role="status"><strong>{packagingDollars(preview.centsPerUnit, 6)} por unidad de material</strong><br />Contenido total comprado: {preview.units} unidades.</p>}
          <label className={styles.check}><input type="checkbox" checked={confirmed} required onChange={e => setConfirmed(e.target.checked)} />Confirmé el material y las unidades contra la factura</label>
          <button className="btn btn-primary" disabled={disabled || !confirmed || !preview || !materialId || !!usedAsIngredient}>Guardar vínculo de packaging</button>
          {link?.materialId && <button type="button" className={styles.link} disabled={disabled} onClick={async () => { if (await save({ action: 'link', sourceType: current.source.sourceType, sourceId: current.source.sourceId, lineIndex: current.lineIndex, materialId: null, version: link.version })) { setConfirmed(false); setMaterialId(''); } }}>Quitar vínculo de packaging</button>}
        </>}
      </fieldset></form>}
    </section>
  </>;
}

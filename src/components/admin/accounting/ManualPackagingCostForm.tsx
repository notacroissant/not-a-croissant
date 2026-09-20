'use client';
import { useRef, useState } from 'react';
import { ledgerToday, moneyCents } from '@/lib/accounting';
import { validateManualPackagingCost, type ManualPackagingCost } from '@/lib/manualPackagingCost';
import type { PackagingMaterial } from '@/lib/packagingCosts';
import type { PackagingSave } from './PackagingPurchases';
import styles from './accounting.module.css';
const dollars = (c: number, digits = 2) => new Intl.NumberFormat('es-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(c / 100);

export default function ManualPackagingCostForm({ material, disabled, hasInvoice, save, onClose }: { material: PackagingMaterial; disabled: boolean; hasInvoice: boolean; save: PackagingSave; onClose: () => void }) {
  const original = material.manualCost;
  const [quantity, setQuantity] = useState(original ? String(original.quantity) : '');
  const [total, setTotal] = useState(original ? (original.amountCents / 100).toFixed(2) : '');
  const [date, setDate] = useState(original?.date || ledgerToday());
  const [note, setNote] = useState(original?.note || '');
  const [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lock = useRef(false);
  let cost: ManualPackagingCost | null = null, issue = '';
  try { cost = validateManualPackagingCost({ quantity: Number(quantity), amountCents: moneyCents(total), date, note }); }
  catch (e) { if (quantity || total) issue = (e as Error).message; }
  const changed = () => { setConfirmed(false); setError(''); };
  return <form className={styles.form} aria-label={`Costo manual de ${material.name}`} onSubmit={async e => {
    e.preventDefault(); if (disabled || lock.current || !confirmed || !cost) return;
    lock.current = true; setBusy(true); setError('');
    try { if (await save({ action: 'manual-cost', materialId: material.id, version: material.manualCostVersion ?? 0, ...cost, confirmed: true })) onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar el costo manual.'); }
    finally { lock.current = false; setBusy(false); }
  }}><fieldset disabled={disabled || busy}>
    <h4>Costo manual de {material.name}</h4>
    <p className={styles.caption}>Sin factura · importe indicado manualmente. Solo calcula costos; no crea facturas, pagos ni gastos contables.</p>
    {hasInvoice && <p className={styles.warning}>Este material ya tiene una factura vinculada. Se usará el precio de esa factura; el costo manual queda como referencia de respaldo.</p>}
    <div className={styles.twoFields}>
      <label>Cantidad total de unidades<input inputMode="numeric" type="number" min="1" max="1000000" step="1" required value={quantity} placeholder="Ej.: 250 cajas" onChange={e => { setQuantity(e.target.value); changed(); }} /></label>
      <label>Costo total · USD<input inputMode="decimal" required maxLength={20} value={total} placeholder="Ej.: 80.00" onChange={e => { setTotal(e.target.value); changed(); }} /></label>
    </div>
    <p className={styles.caption}>Escribe el total pagado por todas esas unidades, no el precio de una caja. Usa punto decimal. Si incluyes envío o impuestos en este total, también se repartirán entre las unidades.</p>
    <label>Fecha de referencia del costo<input type="date" required min="2000-01-01" max={ledgerToday()} value={date} onChange={e => { setDate(e.target.value); changed(); }} /></label>
    <p className={styles.caption}>Es la fecha de esta referencia; no tiene que ser la fecha de compra si no la recuerdas.</p>
    <label>Nota del costo manual (opcional)<input maxLength={200} value={note} placeholder="Ej.: Compra sin factura; incluye envío" onChange={e => { setNote(e.target.value); changed(); }} /></label>
    {issue && <p role="alert" className={styles.warning}>{issue}</p>}
    {cost && <p role="status"><strong>{dollars(cost.amountCents / cost.quantity, 6)} por unidad de material</strong><br />{dollars(cost.amountCents)} entre {cost.quantity} unidades.</p>}
    <label className={styles.check}><input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Confirmo que este costo es manual, sin factura, y no registra un gasto contable</label>
    {error && <p role="alert" className={styles.warning}>{error}</p>}
    <button className="btn btn-primary" disabled={disabled || busy || !confirmed || !cost}>{busy ? 'Guardando…' : 'Guardar costo manual'}</button>
    <button type="button" className={styles.link} disabled={busy} onClick={onClose}>Cancelar costo manual</button>
  </fieldset></form>;
}

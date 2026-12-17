"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { canMarkKitchenReady, MAX_READY_BATCH, type KitchenOrder } from "@/lib/kitchen";
import OrderCard from "./OrderCard";

export default function OrderList({ orders, date, toolbar, admin, disabled, onReady, onAdvance, onUndo, onReview, onReadyMany }: {
  orders: KitchenOrder[]; date: string; toolbar?: ReactNode; admin: boolean; disabled: boolean;
  onReady: (order: KitchenOrder) => void; onAdvance: (order: KitchenOrder) => void;
  onUndo: (order: KitchenOrder) => void; onReview: (order: KitchenOrder, action: "confirm" | "approve") => void;
  onReadyMany: (orders: KitchenOrder[]) => Promise<boolean>;
}) {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<KitchenOrder[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const eligible = orders.filter(o => o.date === date && canMarkKitchenReady(o));
  const changed = selected.some(saved => !orders.some(o => o.id === saved.id && o.version === saved.version && canMarkKitchenReady(o)));
  const busy = disabled || saving;
  function cancel() { setSelected([]); setSelecting(false); }
  async function save() {
    if (busy || changed || !selected.length) return;
    setSaving(true);
    try { if (await onReadyMany(selected)) cancel(); }
    finally { setSaving(false); setConfirming(false); }
  }
  return <>
    <div className="kitchen-batchbar">
      {selecting ? <><strong>{selected.length} seleccionados</strong><button disabled={busy || !eligible.length} onClick={() => setSelected(eligible.slice(0, MAX_READY_BATCH))}>Seleccionar {Math.min(eligible.length, MAX_READY_BATCH)} visibles</button><button className="kitchen-primary" disabled={busy || changed || !selected.length} onClick={() => setConfirming(true)}>Marcar listos ({selected.length})</button><button disabled={saving} onClick={cancel}>Cancelar selección</button></> : <>{toolbar}<button disabled={busy || !eligible.length} onClick={() => setSelecting(true)}>Seleccionar pedidos</button></>}
      {selecting && <small>Solo pedidos confirmados para preparar · máximo {MAX_READY_BATCH} por tanda.</small>}
      {changed && <p role="alert">La selección cambió. Revisa los pedidos y vuelve a seleccionarlos antes de continuar.</p>}
    </div>
    <div className="kitchen-cards">{orders.map(order => <OrderCard key={order.id} order={order} admin={admin} disabled={busy} onReady={() => onReady(order)} onAdvance={() => onAdvance(order)} onUndo={() => onUndo(order)} onReview={action => onReview(order, action)} selection={selecting ? { checked: selected.some(o => o.id === order.id), disabled: !eligible.some(o => o.id === order.id) || (selected.length >= MAX_READY_BATCH && !selected.some(o => o.id === order.id)), onChange: checked => setSelected(previous => checked ? previous.length >= MAX_READY_BATCH ? previous : [...previous.filter(o => o.id !== order.id), order] : previous.filter(o => o.id !== order.id)) } : undefined} />)}</div>
    {confirming && <BatchConfirmation orders={selected} busy={saving} blocked={disabled} changed={changed} onClose={() => setConfirming(false)} onConfirm={() => void save()} />}
  </>;
}

function BatchConfirmation({ orders, busy, blocked, changed, onClose, onConfirm }: { orders: KitchenOrder[]; busy: boolean; blocked: boolean; changed: boolean; onClose: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} className="kitchen-dialog" aria-labelledby="batch-ready-title" onCancel={e => { if (busy) e.preventDefault(); else onClose(); }}>
    <h2 id="batch-ready-title">Marcar {orders.length} pedidos como listos</h2>
    <p>Comprueba que estos pedidos estén preparados y empaquetados. Se avisará a sus clientes.</p>
    <ul className="kitchen-batch-preview">{orders.map(o => <li key={o.id}><b>{o.orderNum}</b> · {o.customerName}<small>{o.lines.map(l => `${l.units ?? "?"} u ${l.name}`).join(" · ")}</small></li>)}</ul>
    {changed && <p role="alert">Un pedido cambió. Vuelve para revisar la selección.</p>}
    <div className="kitchen-dialog-actions"><button disabled={busy} onClick={onClose}>Volver</button><button className="kitchen-primary" disabled={busy || blocked || changed} onClick={onConfirm}>{busy ? "Guardando…" : "Confirmar pedidos listos"}</button></div>
  </dialog>;
}

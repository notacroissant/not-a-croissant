"use client";
import { useEffect, useRef, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import type { Order } from "@/lib/types";
import { inboxOrderHref } from "@/lib/whatsappWorkspace";
import Sheet from "@/components/ui/Sheet";
import { useInvoiceSync } from "@/components/portal/useInvoiceSync";
import { OrderWorkflowProvider } from "./OrderWorkflow";
import OrderWorkspaceBody from "./OrderWorkspaceBody";
import PrepaidPlanSummary from "./PrepaidPlanSummary";
import PrepaidFromOrder from "./PrepaidFromOrder";
import type { OrderActions, OrderWorkspaceTab } from "./orderWorkspaceTypes";

/** A focused subscription also opens historical orders outside the loaded list.
 * The originating screen stays mounted, preserving its filters and scroll.
 */
export default function OrderWorkspace({ orderId: initialOrderId, onClose, actions, onVerify, onViewed, initialTab, onReturnToConversation }: {
  initialTab?: OrderWorkspaceTab;
  onReturnToConversation?: () => void;
  onViewed?: (id: string) => void;
  orderId: string; onClose: () => void; actions: OrderActions; onVerify: (order: Order) => Promise<void>;
}) {
  const { user, isAdmin } = useAuth();
  const [orderId, setOrderId] = useState(initialOrderId);
  useEffect(() => setOrderId(initialOrderId), [initialOrderId]);
  const [order, setOrder] = useState<Order | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [fresh, setFresh] = useState({ order: false, note: false });
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const scope = `${user?.uid ?? ""}:${orderId}`;
  const previousScope = useRef("");
  const [loadedScope, setLoadedScope] = useState("");
  useEffect(() => {
    // Retrying a listener must not unmount the editor and erase its draft.
    // A different order or account still clears all private data.
    if (previousScope.current !== scope) {
      setOrder(null); setNote(null); previousScope.current = scope;
    }
    setLoadedScope(scope); setError(""); setFresh({ order: false, note: false });
    if (!isAdmin || !user?.uid) return;
    let live = true;
    const fail = () => { if (live) setError("No pudimos actualizar este pedido. Reintenta antes de hacer cambios."); };
    const stopOrder = onSnapshot(doc(db, "orders", orderId), { includeMetadataChanges: true }, snapshot => {
      if (!live) return;
      setOrder(snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } as Order : null);
      setFresh(previous => ({ ...previous, order: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites }));
      if (!snapshot.exists()) setError("Este pedido ya no está disponible.");
    }, fail);
    const stopNote = onSnapshot(doc(db, "orderNotes", orderId), { includeMetadataChanges: true }, snapshot => {
      if (!live) return;
      // Empty notes override legacy text too: deleting a note must not revive it.
      setNote(snapshot.exists() ? String(snapshot.data().note ?? "") : null);
      setFresh(previous => ({ ...previous, note: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites }));
    }, fail);
    return () => { live = false; stopOrder(); stopNote(); };
  }, [orderId, user?.uid, isAdmin, attempt, scope]);
  const current = loadedScope === scope && order?.id === orderId ? { ...order, adminNote: note ?? order.adminNote } : null;
  const editable = !!current && fresh.order && fresh.note && !error;
  useEffect(() => { if (editable) onViewed?.(orderId); }, [editable, orderId, onViewed]);
  const invoiceSync = useInvoiceSync(current ? [current] : [], editable);
  if (!isAdmin || !user) return null;
  return <Sheet open maxWidth={760} onClose={onClose} title={current ? `Pedido ${current.orderNum}` : "Abrir pedido"} subtitle="Gestiona el pedido aquí. Al cerrar volverás a la misma pantalla.">
    {error && <p role="alert">{error} <button className="btn" onClick={() => setAttempt(n => n + 1)}>Reintentar</button></p>}
    {invoiceSync.failed && <p role="status">No se pudo actualizar la factura desde Stripe. Su estado podría estar pendiente de sincronizar.</p>}
    {!current && !error && <p role="status">Cargando pedido…</p>}
    {current && <>
      {current.prepaidPlan && <PrepaidPlanSummary plan={current.prepaidPlan} currentId={orderId} onOpen={setOrderId} />}
      <div style={{ marginBottom: 14 }}>{onReturnToConversation ? <button className="btn" onClick={onReturnToConversation}>Volver a la conversación</button> : <a className="btn" href={inboxOrderHref(current)}>Abrir conversación de WhatsApp · {current.customerName}</a>}</div>
      {!editable && <p role="status">Esperando una lectura actualizada. Las acciones están pausadas.</p>}
      <fieldset disabled={!editable} style={{ padding: 0, margin: 0, border: 0, minWidth: 0 }}>
        <PrepaidFromOrder key={orderId} order={current} />
        <OrderWorkflowProvider orderId={orderId}><OrderWorkspaceBody key={orderId} order={current} initialTab={initialTab} actions={actions} onVerify={onVerify} onReturnToConversation={onReturnToConversation} /></OrderWorkflowProvider>
      </fieldset>
    </>}
  </Sheet>;
}



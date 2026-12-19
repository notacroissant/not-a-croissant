"use client";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useKitchen } from "@/components/kitchen/useKitchen";
import { useKitchenToday } from "@/components/kitchen/useKitchenToday";
import OrderActions from "@/components/kitchen/OrderActions";
import Confirmation, { handoffConfirmation, kitchenChangeMessage, reviewConfirmation, type KitchenConfirmation } from "@/components/kitchen/Confirmation";
import type { KitchenOrder } from "@/lib/kitchen";
import type { Order } from "@/lib/types";

interface WorkflowContext {
  kitchen: ReturnType<typeof useKitchen>;
  disabled: boolean;
  change: (order: KitchenOrder, action: string, extra?: object) => Promise<void>;
  review: (order: KitchenOrder, action: "confirm" | "approve") => void;
  advance: (order: KitchenOrder) => void;
}
const Context = createContext<WorkflowContext | null>(null);

/** One shared production snapshot per panel tab, not a request per card. */
export function OrderWorkflowProvider({ children, orderId = "" }: { children: ReactNode; orderId?: string }) {
  const today = useKitchenToday();
  const [focus, setFocus] = useState(orderId);
  const kitchen = useKitchen(today, false, focus);
  const [confirmation, setConfirmation] = useState<KitchenConfirmation | null>(null);
  const [message, setMessage] = useState("");
  const disabled = kitchen.stale || !!kitchen.busy || kitchen.refreshing;
  const undo = kitchen.data?.orders.find(o => o.id === focus && o.canUndo);
  async function change(order: KitchenOrder, action: string, extra: object = {}) {
    if (await kitchen.change(order, action, extra)) {
      setFocus(order.id);
      setConfirmation(null);
      setMessage(kitchenChangeMessage(order, action, extra));
    }
  }
  function advance(order: KitchenOrder) {
    kitchen.clearActionError();
    if ((order.status >= 2 && order.paymentPending) || (order.status === 3 && order.fulfillment === "delivery")) setConfirmation(handoffConfirmation(order));
    else void change(order, "advance");
  }
  return <Context.Provider value={{ kitchen, disabled, change, advance, review: (order, action) => { kitchen.clearActionError(); setConfirmation(reviewConfirmation(order, today, action)); } }}>
    {(kitchen.actionError || kitchen.error || (kitchen.data && kitchen.stale)) && <div className="workflow-notice" role="alert">{kitchen.actionError || kitchen.error || "Actualizando los pedidos. Los cambios están pausados hasta recuperar la conexión."}<button onClick={kitchen.refresh} disabled={kitchen.refreshing}>Actualizar</button>{kitchen.actionError && <button onClick={kitchen.clearActionError}>Cerrar aviso</button>}</div>}
    {message && <div className="workflow-notice" role="status">{message}{undo && <button disabled={disabled} onClick={() => void change(undo, "undo")}>Deshacer · {undo.orderNum}</button>}<button onClick={() => setMessage("")}>Cerrar aviso</button></div>}
    {children}
    {confirmation && <Confirmation value={confirmation} busy={!!kitchen.busy} blocked={kitchen.stale || kitchen.refreshing} error={kitchen.actionError} onClose={() => setConfirmation(null)} onConfirm={patch => void change(confirmation.order, confirmation.action, { ...confirmation.extra, ...patch })} />}
  </Context.Provider>;
}

export default function PanelOrderWorkflow({ order }: { order: Order }) {
  const context = useContext(Context);
  if (!context) return null;
  const view = context.kitchen.data?.orders.find(o => o.id === order.id);
  if (!view) return order.status >= 4 ? <p>Pedido entregado.</p> : <div className="order-workflow"><button disabled>Comprobando estado…</button></div>;
  if (view.stage === "excluded") return <p>Pedido excluido de producción.</p>;
  return <>
    {order.wholesale && view.paymentPending && order.status === 0 &&
      <p>{view.approved ? "Preparación autorizada · pago pendiente" : "Preparación pendiente de autorización"}</p>}
    <OrderActions order={view} admin={context.kitchen.data?.role === "admin"} disabled={context.disabled} onReady={() => void context.change(view, "ready")} onAdvance={() => context.advance(view)} onUndo={() => void context.change(view, "undo")} onReview={action => context.review(view, action)} />
  </>;
}

import { canMarkKitchenReady, type KitchenOrder } from "@/lib/kitchen";
import "./workflow.css";

export interface OrderActionProps {
  order: KitchenOrder; admin: boolean; disabled: boolean;
  onReady: () => void; onAdvance: () => void; onUndo: () => void; onReview: () => void;
}
export default function OrderActions({ order: o, admin, disabled, onReady, onAdvance, onUndo, onReview }: OrderActionProps) {
  const active = !["excluded", "done"].includes(o.stage);
  const canReady = canMarkKitchenReady(o);
  const needsReview = active && o.status < 2 && !canReady;
  const handoff = active && o.status >= 2;
  const handoffBlocked = handoff && o.paymentPending && !admin;
  const canReview = active && admin && o.status === 0;
  const hasOptions = (canReady && o.status === 0) || (canReview && !needsReview);

  return (
    <div className="order-workflow">
      {needsReview && canReview && <button className="kitchen-primary" disabled={disabled} onClick={onReview}>Confirmar pedido →</button>}
      {needsReview && (!canReview) && <p>Administración debe revisar este pedido antes de continuar.</p>}
      {canReady && <><button className="kitchen-primary" disabled={disabled} onClick={onReady}>Marcar listo →</button><p>Cuando esté preparado y empaquetado. Se avisa al cliente.</p></>}
      {handoff && <button className="kitchen-primary" disabled={disabled || handoffBlocked} onClick={onAdvance}>{o.status === 2 && o.fulfillment === "delivery" ? "Enviar a reparto" : "Marcar entregado"} →</button>}
      {handoffBlocked && <p>Pago pendiente: administración debe autorizar la entrega.</p>}
      {hasOptions && <details className="kitchen-order-options">
        <summary>Más opciones</summary>
        {canReady && o.status === 0 && <button disabled={disabled} onClick={onAdvance}>Registrar en preparación</button>}
        {canReview && !needsReview && <button disabled={disabled} onClick={onReview}>Cambiar fecha y franja</button>}
        {canReady && o.status === 0 && <p>Registrar el inicio es opcional. Puedes marcar listo directamente al terminar.</p>}
      </details>}
      {o.canUndo && <button disabled={disabled} onClick={onUndo}>Deshacer último cambio</button>}
    </div>
  );
}

import { canMarkKitchenReady, hasValidKitchenProducts, type KitchenOrder } from "@/lib/kitchen";
import "./workflow.css";

export interface OrderActionProps {
  order: KitchenOrder; admin: boolean; disabled: boolean;
  onReady: () => void; onAdvance: () => void; onUndo: () => void; onReview: (action: "confirm" | "approve") => void;
}
export default function OrderActions({ order: o, admin, disabled, onReady, onAdvance, onUndo, onReview }: OrderActionProps) {
  const active = !["excluded", "done"].includes(o.stage);
  const canReady = canMarkKitchenReady(o);
  const needsReview = active && o.status < 2 && !canReady;
  const handoff = active && o.status >= 2;
  const handoffBlocked = handoff && o.paymentPending && !admin;
  const canReview = active && admin && o.status === 0;
  const canApprove = canReview && o.confirmed && o.paymentPending && !o.approved && hasValidKitchenProducts(o);
  const canReschedule = canReview && o.confirmed;
  const hasOptions = (canReady && o.status === 0) || canReschedule;

  return (
    <div className="order-workflow">
      {canReview && !o.confirmed && <button className="kitchen-primary" disabled={disabled} onClick={() => onReview("confirm")}>Confirmar fecha y franja →</button>}
      {canApprove && <button className="kitchen-primary" disabled={disabled} onClick={() => onReview("approve")}>Autorizar preparación →</button>}
      {canReview && o.confirmed && !hasValidKitchenProducts(o) && <p>Revisa las cantidades y la clasificación de los productos antes de preparar.</p>}
      {needsReview && (!canReview) && <p>Administración debe revisar este pedido antes de continuar.</p>}
      {canReady && <><button className="kitchen-primary" disabled={disabled} onClick={onReady}>Marcar listo →</button><p>Cuando esté preparado y empaquetado. Se avisa al cliente.</p></>}
      {handoff && <button className="kitchen-primary" disabled={disabled || handoffBlocked} onClick={onAdvance}>{o.status === 2 && o.fulfillment === "delivery" ? "Enviar a reparto" : "Marcar entregado"} →</button>}
      {handoffBlocked && <p>Pago pendiente: administración debe autorizar la entrega.</p>}
      {hasOptions && <details className="kitchen-order-options">
        <summary>Más opciones</summary>
        {canReady && o.status === 0 && <button disabled={disabled} onClick={onAdvance}>Registrar en preparación</button>}
        {canReschedule && <button disabled={disabled} onClick={() => onReview("confirm")}>Cambiar fecha y franja</button>}
        {canReady && o.status === 0 && <p>Registrar el inicio es opcional. Puedes marcar listo directamente al terminar.</p>}
      </details>}
      {o.canUndo && <button disabled={disabled} onClick={onUndo}>Deshacer último cambio</button>}
    </div>
  );
}

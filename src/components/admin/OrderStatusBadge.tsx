import { STATUS_LABELS } from "@/lib/catalog";
import type { Order } from "@/lib/types";
import Icon, { type IconName } from "@/components/ui/Icon";
import styles from "./orderStatusBadge.module.css";

const TONES = ["received", "baking", "ready", "transit", "delivered"] as const;
const ICONS: readonly IconName[] = ["bag", "flame", "box", "truck", "check"];

/** Shared visual language for fulfillment; payment remains a separate status. */
export default function OrderStatusBadge({ order }: { order: Pick<Order, "status" | "cancelledAt"> }) {
  const cancelled = !!order.cancelledAt;
  return <span className={styles.badge} data-state={cancelled ? "cancelled" : TONES[order.status]}>
    <Icon name={cancelled ? "x" : ICONS[order.status]} size={14} />
    {cancelled ? "Cancelado" : STATUS_LABELS[order.status]}
  </span>;
}

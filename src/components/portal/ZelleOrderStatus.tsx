"use client";

import { useI18n } from "@/context/I18nContext";
import { zelleOrderConfirmed } from "@/lib/zelleConfirmation";
import type { Order } from "@/lib/types";

export default function ZelleOrderStatus({ order }: { order: Order }) {
  const { t } = useI18n();
  const confirmed = zelleOrderConfirmed(order);
  return <div role="status" style={{ marginTop: 12, padding: 14, border: "1px solid currentColor", borderRadius: 12, fontSize: 14, lineHeight: 1.5 }}>
    <strong>{t(confirmed ? "orders.receiptAccepted" : "confirm.zelleReviewTitle")}</strong>
    <div>{t(confirmed ? "confirm.receiptAcceptedBody" : "confirm.zelleReviewBody")}</div>
  </div>;
}

"use client";
import { useStoreConfig } from "../useStoreConfig";
import { deliveryCoverageLabel } from "@/lib/deliveryArea";

export default function DeliveryAreaException({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const store = useStoreConfig();
  return <label style={{ display: "flex", alignItems: "flex-start", gap: 9, fontSize: 13, lineHeight: 1.45, padding: "10px 0" }}>
    <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} style={{ flex: "none", marginTop: 3 }} />
    <span>Autorizar esta entrega fuera de la zona habitual<small style={{ display: "block", color: "var(--text-faint)" }}>Zona habitual: {deliveryCoverageLabel(store)}. La excepción es solo para este pedido, dentro del estado de Nueva York, y queda registrada.</small></span>
  </label>;
}

"use client";

import CuponesTab, { type CouponActions } from "@/components/admin/CouponsTab";
import { useCart } from "@/context/CartContext";
import Icon from "@/components/ui/Icon";

export function PromosTab({ couponActions, onEmail, canPrice }: {
  couponActions: CouponActions;
  onEmail: () => void;
  canPrice: boolean;
}) {
  const { catalog } = useCart();
  const email = <div className="card" style={{ padding: 22, display: "grid", gap: 12 }}>
    <Icon name="mail" size={24} />
    <h3 style={{ margin: 0 }}>Tus campañas tienen su propio espacio</h3>
    <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
      Prepara cada idioma, revisa los destinatarios y consulta el progreso y los resultados desde Email.
    </p>
    {canPrice
      ? <button className="btn btn-terracotta" onClick={onEmail}>Abrir Email</button>
      : <p style={{ margin: 0, fontSize: 13, color: "var(--text-faint)" }}>Las campañas y la lista de suscriptores las gestiona administración.</p>}
  </div>;
  return canPrice ? <CuponesTab actions={couponActions} catalog={catalog} announcement={email} /> : email;
}

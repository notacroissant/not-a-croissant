"use client";
import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useI18n } from "@/context/I18nContext";
import { capturePromotionLocation, clearPromotionLink, usePromotionLink } from "@/lib/promotionLinkClient";
import Icon from "@/components/ui/Icon";

export function PromotionLinkCapture() {
  const path = usePathname(), search = useSearchParams();
  useEffect(() => { capturePromotionLocation(); }, [path, search]);
  return null;
}
export default function PromotionLinkNotice({ checkout = false, applied = false, busy = false, reason = "", onRemove, onRetry, loginHref }: {
  checkout?: boolean; applied?: boolean; busy?: boolean; reason?: string;
  onRemove?: () => void; onRetry?: () => void; loginHref?: string;
}) {
  const promotion = usePromotionLink();
  const { locale } = useI18n();
  const es = locale === "es";
  if (!promotion.code && !promotion.invalid) return null;
  return <aside aria-label={es ? "Tu promoción" : "Your promotion"} style={{ flex: "none", padding: "12px 18px", background: "var(--cream-alt, #F6DDBE)", color: "var(--ink, #490000)", borderBottom: "1px solid var(--line)", display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap", fontSize: 13, lineHeight: 1.45 }}>
    <Icon name="medialuna" size={24} />
    <div style={{ flex: "1 1 190px", minWidth: 0 }}>
      <strong style={{ overflowWrap: "anywhere" }}>{promotion.invalid ? (es ? "Enlace de promoción inválido" : "Invalid promotion link") : `${promotion.code} · ${applied ? (es ? "Promoción aplicada" : "Promotion applied") : (es ? "Promoción preparada" : "Promotion saved")}`}</strong>
      <p role="status" style={{ margin: "3px 0 0" }}>{promotion.invalid
        ? (es ? "No se ha aplicado ningún beneficio desde este enlace. Puedes continuar en la tienda." : "No benefit was applied from this link. You can continue shopping.")
        : applied ? (es ? "Revisa tu descuento y regalos en el resumen del pedido." : "Review your discount and gifts in the order summary.")
        : busy ? (es ? "Comprobando los requisitos de tu promoción…" : "Checking your promotion's requirements…")
        : checkout ? (reason || (es ? "Comprobaremos el código con tus productos y tus datos. Si no aplica, quítalo para continuar sin promoción." : "We will check the code against your cart and details. If it does not apply, remove it to continue without the promotion."))
        : (es ? "Elige tus medialunas. Comprobaremos los beneficios y requisitos al completar tu pedido." : "Choose your medialunas. We will check benefits and requirements at checkout.")}</p>
      {checkout && !applied && loginHref && <a href={loginHref} style={{ display: "inline-block", marginTop: 6, textDecoration: "underline" }}>{es ? "Inicia sesión para comprobar beneficios personales" : "Sign in to check account-specific benefits"}</a>}
    </div>
    <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
      {checkout && !applied && onRetry && <button type="button" className="btn" disabled={busy} onClick={onRetry}>{es ? "Reintentar" : "Retry"}</button>}
      <button type="button" className="btn" disabled={busy} onClick={onRemove ?? (() => clearPromotionLink())}>{promotion.invalid ? (es ? "Cerrar" : "Dismiss") : (es ? "Quitar promoción" : "Remove promotion")}</button>
    </div>
  </aside>;
}


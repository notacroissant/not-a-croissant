"use client";

import SmsConsent from "./SmsConsent";
import WhatsappConsent from "./WhatsappConsent";
import { useI18n } from "@/context/I18nContext";
import { IconLabel } from "@/components/ui/Icon";

/** The order's consent state remains owned by the existing checkout form. */
export default function CheckoutUpdates({ expanded, onExpandedChange, smsConsent, whatsappConsent, onSmsChange, onWhatsappChange }: {
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
  smsConsent: boolean;
  whatsappConsent: boolean;
  onSmsChange: (checked: boolean) => void;
  onWhatsappChange: (checked: boolean) => void;
}) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  return <section className="quick-updates" aria-labelledby="checkout-updates-title">
    <div className="quick-updates-heading">
      <h2 id="checkout-updates-title"><IconLabel name="mail" size={17}>{en ? "Order updates" : "Avisos del pedido"}</IconLabel></h2>
      <span className="quick-included">{en ? "Email included" : "Correo incluido"}</span>
    </div>
    <p className="quick-email-note">{t("checkout.emailUpdates")}</p>
    <details className="quick-channel-options" open={expanded} onToggle={event => onExpandedChange(event.currentTarget.open)}>
      <summary><span>{en ? "Add WhatsApp or SMS" : "Añadir WhatsApp o SMS"}</span><span className="quick-optional">{whatsappConsent ? "WhatsApp" : smsConsent ? "SMS" : en ? "Optional" : "Opcional"}</span></summary>
      <div className="quick-channel-body">
        <p>{en ? "You can place your order without enabling either option. Choose only the channel you prefer." : "Puedes hacer el pedido sin activar ninguna opción. Elige solo el canal que prefieras."}</p>
        <WhatsappConsent checked={whatsappConsent} onChange={onWhatsappChange} locale={locale} />
        <SmsConsent checked={smsConsent} onChange={onSmsChange} locale={locale} />
      </div>
    </details>
  </section>;
}

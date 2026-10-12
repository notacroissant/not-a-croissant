import type { Metadata } from "next";
import LegalPage, { LH, LP } from "@/components/LegalPage";
import { t } from "@/lib/i18n";
import { getServerLocale } from "@/lib/i18n/server";

export const metadata: Metadata = {
  title: "Términos y condiciones · Not a Croissant",
  description: "Términos y condiciones de uso y compra en Not a Croissant.",
};

export default async function TermsPage() {
  const locale = await getServerLocale();
  return (
    <LegalPage locale={locale} title={t(locale, "terms.title")} updated={locale === "en" ? "October 11, 2026" : "11 de octubre de 2026"}>
      <LP>{t(locale, "terms.intro")}</LP>
      <section id="communications">
        <LH>{locale === "en" ? "Order communications" : "Comunicaciones del pedido"}</LH>
        <LP>{locale === "en"
          ? "We send account and order communications to the email address you provide, including private order links, payment instructions when payment is available, confirmations, and pickup or delivery updates. These are service communications about your account or purchase. Ordering does not subscribe you to marketing emails; newsletter subscriptions are separate and optional."
          : "Enviamos las comunicaciones de tu cuenta y tus pedidos al correo que facilitas, incluidos enlaces privados, instrucciones de pago cuando esté habilitado, confirmaciones y avisos de recogida o entrega. Son comunicaciones de servicio sobre tu cuenta o compra. Hacer un pedido no te suscribe a correos de marketing; la suscripción al newsletter es independiente y opcional."}</LP>
        <LP>{locale === "en"
          ? "Provide an email address you can access and check that it is correct. Keep your private order link confidential because it grants access to your order. Your contact phone number helps us coordinate pickup or delivery when needed. For assistance with a notification, contact orders@notacroissant.com and include your order number."
          : "Facilita un correo al que tengas acceso y comprueba que sea correcto. Mantén privado el enlace de tu pedido porque permite acceder a él. Tu teléfono de contacto nos ayuda a coordinar la recogida o entrega cuando sea necesario. Si necesitas ayuda con un aviso, escribe a orders@notacroissant.com e incluye tu número de pedido."}</LP>
        <section id="sms">
          <LH>{locale === "en" ? "Not a Croissant order SMS terms" : "Condiciones de SMS del pedido de Not a Croissant"}</LH>
          <LP>{locale === "en" ? "By choosing the optional SMS checkbox when submitting an order, you agree to receive automated messages from Not a Croissant at the mobile number you provide about that order: confirmations, private order links, payment instructions and reminders, and pickup or delivery updates. Message frequency varies by order. Message and data rates may apply. No marketing messages. Consent is not a condition of purchase. The checkbox is not preselected and you can complete checkout with it unchecked." : "Al elegir la casilla SMS opcional al enviar un pedido, aceptas recibir mensajes automáticos de Not a Croissant en el móvil que facilitas sobre ese pedido: confirmaciones, enlaces privados, instrucciones y recordatorios de pago, y avisos de recogida o entrega. La frecuencia varía según el pedido. Pueden aplicarse cargos por mensajes y datos. No se enviará publicidad. El consentimiento no es condición de compra. La casilla no está preseleccionada y puedes completar la compra sin marcarla."}</LP>
          <LP>{locale === "en" ? "Reply STOP to unsubscribe from SMS. Reply HELP for help or email hola@notacroissant.com. Reply START to resume the order SMS you previously chose. Email order updates remain available after you unsubscribe from SMS. Use a mobile number with the +1 country calling code that you own or are authorized to use. SMS delivery depends on carrier availability; carriers are not liable for delayed or undelivered messages. SMS starts only after the service is approved and activated." : "Responde STOP para darte de baja de SMS. Responde HELP para obtener ayuda o escribe a hola@notacroissant.com. Responde START para reanudar los avisos SMS del pedido que elegiste anteriormente. Los avisos por correo siguen disponibles después de darte de baja de SMS. Usa un móvil con prefijo +1 que sea tuyo o que estés autorizado a utilizar. La entrega de SMS depende de la disponibilidad del operador; los operadores no son responsables de mensajes retrasados o no entregados. SMS comienza únicamente tras la aprobación y activación del servicio."}</LP>
          <LP><a href="/sms">{locale === "en" ? "SMS consent and service status" : "Consentimiento SMS y estado del servicio"}</a>{" · "}<a href="/privacy#sms">{locale === "en" ? "SMS privacy" : "Privacidad SMS"}</a></LP>
        </section>
        <LP><a href="/privacy#communications">{locale === "en" ? "Privacy Policy" : "Política de privacidad"}</a></LP>
      </section>

      <LH>{t(locale, "terms.who.h")}</LH>
      <LP>{t(locale, "terms.who.p")}</LP>

      <LH>{t(locale, "terms.orders.h")}</LH>
      <LP>
        {t(locale, "terms.orders.p1a")} <em>NAC-XXXXXX</em>{t(locale, "terms.orders.p1b")}{" "}
        <strong>{t(locale, "terms.orders.p1strong")}</strong>{t(locale, "terms.orders.p1c")}
      </LP>
      <LP>{t(locale, "terms.orders.p2")}</LP>

      <LH>{t(locale, "terms.pay.h")}</LH>
      <LP>{t(locale, "terms.pay.p1")}</LP>
      <LP>
        <strong>{t(locale, "terms.pay.cardLabel")}</strong> {t(locale, "terms.pay.cardBody")}
        <br />
        <strong>{t(locale, "terms.pay.zelleLabel")}</strong> {t(locale, "terms.pay.zelleBody")}
      </LP>

      <LH>{t(locale, "terms.fulfill.h")}</LH>
      <LP>
        <strong>{t(locale, "terms.fulfill.pickupLabel")}</strong> {t(locale, "terms.fulfill.pickupBody")}
        <br />
        <strong>{t(locale, "terms.fulfill.deliveryLabel")}</strong> {t(locale, "terms.fulfill.deliveryBody1")}{" "}
        <strong>{t(locale, "terms.fulfill.deliveryStrong")}</strong>{t(locale, "terms.fulfill.deliveryBody2")}
      </LP>

      <LH>{t(locale, "terms.cancel.h")}</LH>
      <LP>
        {t(locale, "terms.cancel.p1")}{" "}
        <a href="/refunds" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          {t(locale, "terms.cancel.link")}
        </a>{" "}
        {t(locale, "terms.cancel.p2")}
      </LP>

      <LH>{t(locale, "terms.allergens.h")}</LH>
      <LP>
        {t(locale, "terms.allergens.p1")} <strong>{t(locale, "terms.allergens.strong1")}</strong>{" "}
        {t(locale, "terms.allergens.p2")} <strong>{t(locale, "terms.allergens.strong2")}</strong>{" "}
        {t(locale, "terms.allergens.p3")}
      </LP>

      <LH>{t(locale, "terms.use.h")}</LH>
      <LP>{t(locale, "terms.use.p")}</LP>

      <LH>{t(locale, "terms.liability.h")}</LH>
      <LP>{t(locale, "terms.liability.p")}</LP>

      <LH>{t(locale, "terms.changes.h")}</LH>
      <LP>{t(locale, "terms.changes.p")}</LP>

      <LH>{t(locale, "legal.contact.h")}</LH>
      <LP>
        {t(locale, "terms.contact.lead")}{" "}
        <a href="https://instagram.com/notacroissantnyc" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          @notacroissantnyc
        </a>{" "}
        {t(locale, "legal.contact.mid")}{" "}
        <a href="mailto:orders@notacroissant.com" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          orders@notacroissant.com
        </a>
        .
      </LP>
    </LegalPage>
  );
}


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
    <LegalPage locale={locale} title={t(locale, "terms.title")} updated={locale === "en" ? "October 4, 2026" : "4 de octubre de 2026"}>
      <LP>{t(locale, "terms.intro")}</LP>
      <section id="sms">
        <LH>{locale === "en" ? "Not a Croissant — Order SMS" : "Not a Croissant — SMS de pedidos"}</LH>
        <LP>{locale === "en"
          ? "By selecting the optional, unchecked SMS consent box during checkout and submitting your order, you authorize Not a Croissant to send automated transactional text messages to the mobile number you provide. This program covers private order links, payment instructions when payment is available, receipt upload reminders, order confirmations, and pickup or delivery updates. No marketing or promotional messages are included. Consent is not a condition of purchase; you may continue with email only."
          : "Al marcar la casilla opcional y desmarcada por defecto de consentimiento SMS y enviar el pedido, autorizas a Not a Croissant a enviar mensajes de texto automáticos relacionados con tu pedido al móvil indicado. El programa incluye enlaces privados del pedido, instrucciones de pago cuando esté habilitado, recordatorios para subir el comprobante, confirmaciones y avisos de recogida o entrega. No incluye publicidad ni promociones. El consentimiento no es condición de compra; puedes continuar solo con correo."}</LP>
        <LP>{locale === "en"
          ? "Message frequency varies based on your orders and their status. Message and data rates may apply. Reply STOP to unsubscribe; you may receive a final opt-out confirmation. Reply HELP for help, or contact hola@notacroissant.com. Opting out of texts does not cancel an order."
          : "La frecuencia de mensajes varía según tus pedidos y su estado. Pueden aplicarse cargos por mensajes y datos. Responde STOP para darte de baja; puedes recibir una confirmación final de baja. Responde HELP para obtener ayuda o escribe a hola@notacroissant.com. Darse de baja de SMS no cancela el pedido."}</LP>
        <LP>{locale === "en"
          ? "Provide a number you control and tell us if it changes. Delivery is subject to carrier availability; carriers are not liable for delayed or undelivered messages. Keep your private order link confidential because it grants access to your order. SMS service activation is pending registration and technical setup; until then, order communications continue by email."
          : "Facilita un número que controles y avísanos si cambia. La entrega depende de la disponibilidad del operador; los operadores no son responsables de mensajes retrasados o no entregados. Mantén privado el enlace de tu pedido porque permite acceder a él. La activación de SMS está pendiente del registro y la configuración técnica; mientras tanto, las comunicaciones del pedido continúan por correo."}</LP>
        <LP><a href="/privacy#sms">{locale === "en" ? "Privacy Policy" : "Política de privacidad"}</a></LP>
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
        <a href="mailto:hola@notacroissant.com" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          hola@notacroissant.com
        </a>
        .
      </LP>
    </LegalPage>
  );
}

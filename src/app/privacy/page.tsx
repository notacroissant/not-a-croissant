import type { Metadata } from "next";
import LegalPage, { LH, LP } from "@/components/LegalPage";
import { t } from "@/lib/i18n";
import { getServerLocale } from "@/lib/i18n/server";

export const metadata: Metadata = {
  title: "Política de privacidad · Not a Croissant",
  description: "Cómo Not a Croissant recopila, usa y protege tus datos.",
};

export default async function PrivacyPage() {
  const locale = await getServerLocale();
  return (
    <LegalPage locale={locale} title={t(locale, "privacy.title")} updated={locale === "en" ? "October 12, 2026" : "12 de octubre de 2026"}>
      <LP>{t(locale, "privacy.intro")}</LP>
      <section id="communications">
        <LH>{locale === "en" ? "Order communications" : "Comunicaciones del pedido"}</LH>
        <LP>{locale === "en"
          ? "We use your email address for communications about your account and orders, including private order links, payment instructions when payment is available, confirmations, and pickup or delivery updates. Placing an order does not subscribe you to marketing emails. Newsletter subscriptions are separate and optional."
          : "Usamos tu correo para comunicaciones de tu cuenta y tus pedidos, incluidos enlaces privados, instrucciones de pago cuando esté habilitado, confirmaciones y avisos de recogida o entrega. Hacer un pedido no te suscribe a correos de marketing. La suscripción al newsletter es independiente y opcional."}</LP>
        <LP>{locale === "en"
          ? "We keep your contact phone number to coordinate pickup or delivery when needed. We do not sell, rent, or share phone numbers or communication preferences with third parties for marketing or promotional purposes. Previously recorded communication preferences remain part of your order history; you can contact hola@notacroissant.com to request a review, correction or deletion."
          : "Conservamos tu teléfono de contacto para coordinar la recogida o entrega cuando sea necesario. No vendemos, alquilamos ni compartimos teléfonos o preferencias de comunicación con terceros para marketing o promociones. Las preferencias de comunicación registradas anteriormente forman parte del historial de tus pedidos; puedes solicitar su revisión, corrección o eliminación escribiendo a hola@notacroissant.com."}</LP>
        <section id="sms">
          <LH>{locale === "en" ? "Optional order SMS" : "SMS opcionales del pedido"}</LH>
          <LP>{locale === "en" ? "Message frequency varies by order. Message and data rates may apply." : "La frecuencia varía según el pedido. Pueden aplicarse cargos por mensajes y datos."}</LP>
          <LP>{locale === "en" ? "If you affirmatively choose the separate, unchecked SMS checkbox at checkout, we store the mobile number, consent time, form source, language and exact version of the disclosure with your order. Entering a phone number or placing an order alone does not provide SMS consent. You can buy without SMS. We retain this record and delivery/opt-out records to honor your preferences, provide support and document consent." : "Si eliges expresamente la casilla SMS independiente y desmarcada en el checkout, guardamos con tu pedido el móvil, la fecha de consentimiento, el formulario de origen, el idioma y la versión exacta del texto aceptado. Introducir un teléfono o hacer un pedido no constituye consentimiento SMS. Puedes comprar sin SMS. Conservamos este registro y los registros de envío y baja para respetar tus preferencias, dar soporte y documentar el consentimiento."}</LP>
          <LP>{locale === "en" ? "Mobile information, SMS opt-in data and consent are not sold, rented or shared with third parties or affiliates for marketing or promotional purposes. We disclose only the information needed to service providers, including Twilio, to deliver and operate the order messaging service. These providers process it on our behalf. Reply STOP to unsubscribe or HELP for help. Contact hola@notacroissant.com to review, correct or request deletion of your data." : "La información móvil, los datos de suscripción SMS y el consentimiento no se venden, alquilan ni comparten con terceros o afiliados para marketing o promociones. Facilitamos únicamente la información necesaria a proveedores, incluido Twilio, para entregar y operar los mensajes del pedido. Estos proveedores la procesan por nuestra cuenta. Responde STOP para darte de baja o HELP para obtener ayuda. Escribe a hola@notacroissant.com para revisar, corregir o solicitar la eliminación de tus datos."}</LP>
          <LP><a href="/sms">{locale === "en" ? "SMS consent, service status and help" : "Consentimiento SMS, estado del servicio y ayuda"}</a>{" · "}<a href="/terms#sms">{locale === "en" ? "SMS terms" : "Condiciones SMS"}</a></LP>
        </section>
        <LP><a href="/terms#communications">{locale === "en" ? "Order communication terms" : "Condiciones de las comunicaciones del pedido"}</a></LP>
      </section>

      <LH>{t(locale, "privacy.collect.h")}</LH>
      <LP>
        <strong>{t(locale, "privacy.collect.accountLabel")}</strong> {t(locale, "privacy.collect.accountBody")}
        <br />
        <strong>{t(locale, "privacy.collect.ordersLabel")}</strong> {t(locale, "privacy.collect.ordersBody")}
        <br />
        <strong>{t(locale, "privacy.collect.deliveryLabel")}</strong> {t(locale, "privacy.collect.deliveryBody")}
        <br />
        <strong>{t(locale, "privacy.collect.payLabel")}</strong> {t(locale, "privacy.collect.payBody")}
      </LP>

      <LH>{t(locale, "privacy.use.h")}</LH>
      <LP>{t(locale, "privacy.use.p")}</LP>

      <LH>{t(locale, "privacy.share.h")}</LH>
      <LP>{t(locale, "privacy.share.p1")}</LP>
      <LP>
        <strong>{t(locale, "privacy.share.firebaseLabel")}</strong> {t(locale, "privacy.share.firebaseBody")}
        <br />
        <strong>{t(locale, "privacy.share.stripeLabel")}</strong> {t(locale, "privacy.share.stripeBody")}
        <br />
        <strong>{t(locale, "privacy.share.resendLabel")}</strong> {t(locale, "privacy.share.resendBody")}
        <br />
        <strong>{t(locale, "privacy.share.vercelLabel")}</strong> {t(locale, "privacy.share.vercelBody")}
      </LP>
      <LP>{t(locale, "privacy.share.p2")}</LP>

      <LH>{t(locale, "privacy.retention.h")}</LH>
      <LP>{t(locale, "privacy.retention.p")}</LP>

      <LH>{t(locale, "privacy.security.h")}</LH>
      <LP>{t(locale, "privacy.security.p")}</LP>

      <LH>{t(locale, "privacy.rights.h")}</LH>
      <LP>{t(locale, "privacy.rights.p")}</LP>

      <LH>{t(locale, "privacy.minors.h")}</LH>
      <LP>{t(locale, "privacy.minors.p")}</LP>

      <LH>{t(locale, "legal.contact.h")}</LH>
      <LP>
        {t(locale, "privacy.contact.lead")}{" "}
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


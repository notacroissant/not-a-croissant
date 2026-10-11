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
    <LegalPage locale={locale} title={t(locale, "privacy.title")} updated={locale === "en" ? "October 11, 2026" : "11 de octubre de 2026"}>
      <LP>{t(locale, "privacy.intro")}</LP>
      <section id="socio">
        <LH>{locale === "en" ? "Previous membership records" : "Registros de membresía anteriores"}</LH>
        <LP>{locale === "en"
          ? "The membership-card program is closed. We no longer accept cards, read card images or create memberships. Previously recorded account associations and review records remain private for recordkeeping. Existing unreviewed images remain subject to their 30-day expiry and daily cleanup. Contact hola@notacroissant.com to request access, correction or deletion. Promotions now use discount codes without uploading a card."
          : "El programa de carnets está cerrado. Ya no aceptamos carnets, leemos sus imágenes ni creamos membresías. Los vínculos de cuenta y registros de revisión anteriores siguen siendo privados para conservar el historial. Las imágenes pendientes mantienen su vencimiento de 30 días y la limpieza diaria. Puedes solicitar acceso, corrección o eliminación escribiendo a hola@notacroissant.com. Las promociones funcionan mediante códigos, sin subir un carnet."}</LP>
      </section>
      <section id="communications">
        <LH>{locale === "en" ? "Order communications by email" : "Comunicaciones del pedido por correo"}</LH>
        <LP>{locale === "en"
          ? "We use your email address for communications about your account and orders, including private order links, payment instructions when payment is available, confirmations, and pickup or delivery updates. Placing an order does not subscribe you to marketing emails. Newsletter subscriptions are separate and optional."
          : "Usamos tu correo para comunicaciones de tu cuenta y tus pedidos, incluidos enlaces privados, instrucciones de pago cuando esté habilitado, confirmaciones y avisos de recogida o entrega. Hacer un pedido no te suscribe a correos de marketing. La suscripción al newsletter es independiente y opcional."}</LP>
        <LP>{locale === "en"
          ? "We keep your contact phone number to coordinate pickup or delivery when needed. We do not sell, rent, or share phone numbers or communication preferences with third parties for marketing or promotional purposes. Previously recorded communication preferences remain part of your order history; you can contact hola@notacroissant.com to request a review, correction or deletion."
          : "Conservamos tu teléfono de contacto para coordinar la recogida o entrega cuando sea necesario. No vendemos, alquilamos ni compartimos teléfonos o preferencias de comunicación con terceros para marketing o promociones. Las preferencias de comunicación registradas anteriormente forman parte del historial de tus pedidos; puedes solicitar su revisión, corrección o eliminación escribiendo a hola@notacroissant.com."}</LP>
        <div id="sms"><LP>{locale === "en" ? "SMS service is inactive. Order notifications are sent by email." : "El servicio SMS está inactivo. Los avisos del pedido se envían por correo."}</LP></div>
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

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
    <LegalPage locale={locale} title={t(locale, "privacy.title")} updated={locale === "en" ? "October 5, 2026" : "5 de octubre de 2026"}>
      <LP>{t(locale, "privacy.intro")}</LP>
      <section id="socio">
        <LH>{locale === 'en' ? 'SOCIO membership cards' : 'Carnets de membresía SOCIO'}</LH>
        <LP>{locale === 'en'
          ? 'If you upload a SOCIO card, we send its image to Google Cloud Vision to suggest your name, club and member ID. This does not verify membership. Before you submit an application, our application does not store the image on our servers; a temporary copy remains in your browser tab, expires after 24 hours and is removed from the tab when you submit. Upload only your SOCIO card, not a government identity document.'
          : 'Si subes un carnet SOCIO, enviamos su imagen a Google Cloud Vision para sugerir tu nombre, club e ID de socio. Esto no verifica la membresía. Antes de enviar la solicitud, nuestra aplicación no guarda la imagen en nuestros servidores; una copia temporal queda en la pestaña del navegador, vence a las 24 horas y se elimina de la pestaña al enviar. Sube únicamente el carnet SOCIO, no un documento de identidad oficial.'}</LP>
        <LP>{locale === 'en'
          ? 'When you submit with a verified account, we keep the card privately for administrator review and may verify the minimum membership details with SOCIO or the issuing club. The image is deleted when reviewed; unreviewed images expire after 30 days and are removed by the next daily cleanup. We retain the member ID, club, account association and review record to manage benefits and prevent duplicate use. This process does not subscribe you to marketing. Contact hola@notacroissant.com to request a correction or deletion.'
          : 'Al enviar la solicitud con una cuenta verificada, guardamos el carnet de forma privada para revisión por administradores y podemos comprobar los datos mínimos de membresía con SOCIO o el club emisor. La imagen se elimina al revisarla; las imágenes sin revisar vencen a los 30 días y se borran en la siguiente limpieza diaria. Conservamos el ID de socio, club, vínculo con la cuenta y registro de revisión para gestionar los beneficios y evitar usos duplicados. Este proceso no te suscribe a publicidad. Puedes solicitar corrección o eliminación escribiendo a hola@notacroissant.com.'}</LP>
      </section>
      <section id="sms">
        <LH>{locale === "en" ? "SMS / text messaging privacy" : "Privacidad de SMS / mensajes de texto"}</LH>
        <LP>{locale === "en"
          ? "If you select the optional SMS checkbox during checkout, we record your phone number, your consent, the date and time, the form used, and the version and wording of the disclosure. We use this information only to manage consent and provide order-related messages: private order links, payment instructions, receipt reminders, and pickup or delivery updates. Entering a phone number alone does not authorize SMS. SMS consent is separate from email communications and is not required to purchase."
          : "Si marcas la casilla opcional de SMS al comprar, guardamos tu número, autorización, fecha y hora, formulario utilizado y versión y texto del aviso. Usamos estos datos únicamente para gestionar el consentimiento y enviar mensajes del pedido: enlaces privados, instrucciones de pago, recordatorios del comprobante y avisos de recogida o entrega. Introducir un teléfono por sí solo no autoriza SMS. El consentimiento SMS es independiente de los correos y no es necesario para comprar."}</LP>
        <LP>{locale === "en"
          ? "We do not sell, rent, or share mobile information with third parties or affiliates for marketing or promotional purposes. SMS opt-in data and consent are excluded from any marketing data sharing. We may provide the minimum necessary information to service providers, such as Twilio and mobile carriers, solely to deliver messages and operate this service on our behalf, not for their own marketing."
          : "No vendemos, alquilamos ni compartimos información móvil con terceros o afiliados para marketing o promociones. Los datos de aceptación y consentimiento SMS quedan excluidos de cualquier intercambio de datos de marketing. Podemos facilitar la información mínima necesaria a proveedores como Twilio y operadores móviles exclusivamente para entregar mensajes y prestar este servicio por nuestra cuenta, no para su propio marketing."}</LP>
        <LP>{locale === "en"
          ? "You may withdraw SMS consent by replying STOP to a message or contacting hola@notacroissant.com. For assistance, reply HELP or email us. We retain consent and opt-out records as needed to honor your choices, resolve disputes, and meet applicable obligations. SMS activation is pending; email remains available."
          : "Puedes retirar el consentimiento SMS respondiendo STOP a un mensaje o escribiendo a hola@notacroissant.com. Para obtener ayuda, responde HELP o escríbenos. Conservamos los registros de consentimiento y baja según sea necesario para respetar tus preferencias, resolver incidencias y cumplir las obligaciones aplicables. La activación de SMS está pendiente; el correo sigue disponible."}</LP>
        <LP><a href="/terms#sms">{locale === "en" ? "SMS terms and conditions" : "Términos y condiciones de SMS"}</a></LP>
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

import FunnelPrivacy from "@/components/FunnelPrivacy";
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
    <LegalPage locale={locale} title={t(locale, "privacy.title")} updated={locale === "en" ? "December 19, 2026" : "19 de diciembre de 2026"}>
      <LP>{t(locale, "privacy.intro")}</LP>
      <section id="communications">
        <LH>{locale === "en" ? "Optional cart reminder" : "Aviso opcional de carrito"}</LH>
        <LP>{locale === "en"
          ? "Verified accounts can request one email after 24 hours if no order was placed. Uncheck the box at checkout to cancel. We record the request, account, email identifier, language and time to check for orders, honor opt-outs and limit marketing to one email every 30 days. Your cart stays in your browser. This does not subscribe you to the newsletter."
          : "Las cuentas verificadas pueden solicitar un único correo a las 24 horas si no hicieron el pedido. Desmarca la casilla al comprar para cancelar. Registramos la solicitud, la cuenta, un identificador del correo, el idioma y la hora para comprobar si hubo pedido, respetar las bajas y limitar los correos comerciales a uno cada 30 días. El carrito queda en tu navegador. No te suscribimos al boletín."}</LP>
        <LH>{locale === "en" ? "Order communications" : "Comunicaciones del pedido"}</LH>
        <LP>{locale === "en"
          ? "We use your email address for communications about your account and orders, including private order links, payment instructions when payment is available, confirmations, and pickup or delivery updates. Placing an order does not subscribe you to marketing emails. Newsletter subscriptions are separate and optional."
          : "Usamos tu correo para comunicaciones de tu cuenta y tus pedidos, incluidos enlaces privados, instrucciones de pago cuando esté habilitado, confirmaciones y avisos de recogida o entrega. Hacer un pedido no te suscribe a correos de marketing. La suscripción al newsletter es independiente y opcional."}</LP>
        <LP>{locale === "en"
          ? "We keep your contact phone number to coordinate pickup or delivery when needed. We do not sell, rent, or share phone numbers or communication preferences with third parties for marketing or promotional purposes. Previously recorded communication preferences remain part of your order history; you can contact hola@notacroissant.com to request a review, correction or deletion."
          : "Conservamos tu teléfono de contacto para coordinar la recogida o entrega cuando sea necesario. No vendemos, alquilamos ni compartimos teléfonos o preferencias de comunicación con terceros para marketing o promociones. Las preferencias de comunicación registradas anteriormente forman parte del historial de tus pedidos; puedes solicitar su revisión, corrección o eliminación escribiendo a hola@notacroissant.com."}</LP>
        <section id="whatsapp">
          <LH>{locale === "en" ? "Optional order WhatsApp" : "WhatsApp opcional del pedido"}</LH>
          <LP>{locale === "en" ? "WhatsApp order updates require separate, optional consent. We keep the phone number, consent time, form source, disclosure version and language. Choose WhatsApp or SMS; email remains available. We share the necessary number and order details with Twilio and Meta to deliver these updates, never for advertising. We retain delivery and error history to operate the service and honor your preferences. Reply STOP or BAJA in WhatsApp to stop automated updates; contact hola@notacroissant.com to review your preferences or data. Consent is not required to buy. The service begins after approval and activation, for new orders only." : "Los avisos por WhatsApp requieren un consentimiento independiente y opcional. Guardamos el teléfono, fecha, origen, versión del texto aceptado e idioma. Elige WhatsApp o SMS; el correo sigue disponible. Compartimos con Twilio y Meta el número y los detalles necesarios del pedido para entregar estos avisos, nunca para publicidad. Conservamos el historial de entrega y errores para operar el servicio y respetar tus preferencias. Responde STOP o BAJA en WhatsApp para detener los avisos automáticos; escribe a hola@notacroissant.com para revisar tus preferencias o datos. El consentimiento no es requisito para comprar. El servicio comenzará tras la aprobación y activación, solo para pedidos nuevos."}</LP>
        </section>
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

      <section id="purchase-measurement">
        <LH>{locale === "en" ? "Cookies and optional analytics" : "Cookies y analítica opcional"}</LH>
        <LP>{locale === "en"
          ? "We use essential cookies and browser storage for sign-in, your cart, language, security and payments. They keep the shop working. Optional analytics stays off unless you choose Accept analytics. Necessary only lets you shop normally. We remember your choice in this browser for 180 days; you can change it here or through Cookie preferences in the homepage footer. SMS consent is separate."
          : "Usamos cookies y almacenamiento del navegador necesarios para iniciar sesión, guardar el carrito y el idioma, proteger la web y gestionar pagos. La analítica opcional permanece desactivada hasta que elijas Aceptar analítica. Con Solo necesarias puedes comprar con normalidad. Recordamos tu elección en este navegador durante 180 días; puedes cambiarla aquí o en Preferencias de cookies, al pie de la página de inicio. El consentimiento SMS es independiente."}</LP>
        <LP>{locale === "en"
          ? "With your permission, we measure store visits, carts, checkout openings, orders and confirmed payments to improve our shop. We use a random identifier stored in your browser tab, expiring after 30 minutes of inactivity or 24 hours. It may be attached to your order to attribute a later payment to that visit for up to 90 days. Recent interactions and the current shopping step may appear anonymously in our private dashboard for five minutes. Analytics records contain dates, stages, a general traffic source and device category, without names, email addresses, phone numbers, full URLs or payment details. Session records are scheduled for deletion after 120 days; aggregate daily counts are retained. Firebase processes these records on our behalf."
          : "Con tu permiso, medimos visitas a la tienda, carritos, aperturas del checkout, pedidos y pagos confirmados para mejorar la web. Usamos un identificador aleatorio en la pestaña del navegador, que caduca tras 30 minutos de inactividad o 24 horas. Puede vincularse al pedido para atribuir un pago posterior a esa visita durante hasta 90 días. Las interacciones recientes y el paso de compra pueden aparecer de forma anónima en nuestro panel privado durante cinco minutos. Los registros analíticos contienen fechas, etapas, un origen general y una categoría de dispositivo, sin nombres, correos, teléfonos, URL completas ni datos de pago. Programamos la eliminación de los registros de sesión tras 120 días; conservamos los recuentos diarios agregados. Firebase procesa estos registros por nuestra cuenta."}</LP>
        <LP>{locale === "en"
          ? "The same choice controls Vercel Web Analytics, which measures page visits without third-party cookies. We limit it to public shop and information pages and strip query strings and fragments from page URLs. Our optional analytics systems respect Do Not Track and Global Privacy Control."
          : "La misma elección controla Vercel Web Analytics, que mide visitas sin cookies de terceros. La limitamos a páginas públicas de la tienda e información y quitamos los parámetros y fragmentos de las URL enviadas. Nuestros sistemas de analítica opcional respetan Do Not Track y Global Privacy Control."}</LP>
        <LP>{locale === "en"
          ? "If you accept optional analytics after seeing the Google Analytics notice, Google measures visits to public shop pages. Google receives the public page address without query parameters, the referring site, browser and device information, and analytics cookie identifiers. We limit these cookies to 180 days and disable advertising storage and personalization. We exclude account, checkout, order and admin pages. Earlier choices do not enable Google Analytics. You can change your choice in Cookie preferences. "
          : "Si aceptas la analítica opcional tras ver el aviso de Google Analytics, Google mide las visitas a páginas públicas de la tienda. Google recibe la dirección pública sin parámetros, el sitio de procedencia, información del navegador y dispositivo e identificadores de cookies de analítica. Limitamos estas cookies a 180 días y desactivamos el almacenamiento publicitario y la personalización de anuncios. Excluimos la cuenta, el proceso de pago, los pedidos y la administración. Los permisos anteriores no activan Google Analytics. Puedes cambiar tu elección en Preferencias de cookies. "}
          <a href="https://policies.google.com/privacy" rel="noreferrer">{locale === "en" ? "Google Privacy Policy" : "Política de privacidad de Google"}</a>
        </LP>
        <LP>{locale === "en"
          ? "Withdrawing permission stops future optional browser measurement immediately. We also notify our server to stop future purchase attribution for that browser’s consent identifier, including other visits covered by that choice. If you are offline, the browser retries when connected. Already recorded aggregate counts and essential order records remain. Minimal consent and withdrawal records (random identifier, version and dates, without contact details) are scheduled for deletion within 300 days of the choice or withdrawal."
          : "Retirar el permiso detiene de inmediato la medición opcional futura del navegador. También avisamos al servidor para detener futuras atribuciones de compra del identificador de consentimiento de ese navegador, incluidas otras visitas cubiertas por esa elección. Si no hay conexión, el navegador reintenta al recuperarla. Conservamos los recuentos agregados ya registrados y los datos necesarios del pedido. Programamos la eliminación de los registros mínimos de consentimiento y retirada (identificador aleatorio, versión y fechas, sin datos de contacto) en un plazo de 300 días desde la elección o retirada."}</LP>
        <FunnelPrivacy en={locale === "en"} />
      </section>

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



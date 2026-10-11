import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LH, LP } from "@/components/LegalPage";
import { getServerLocale } from "@/lib/i18n/server";
import { smsDisclosure } from "@/lib/smsConsent";
import { orderSmsActive } from "@/lib/orderSms";

export const metadata: Metadata = { title: "SMS del pedido · Not a Croissant", description: "Consentimiento opcional, estado del servicio y ayuda para los SMS de tus pedidos.", alternates: { canonical: "https://www.notacroissant.com/sms" } };
export const dynamic = "force-dynamic";

export default async function SmsPage() {
  const locale = await getServerLocale(), en = locale === "en", active = await orderSmsActive();
  return <LegalPage locale={locale} title={en ? "Order SMS" : "SMS de tu pedido"} updated={en ? "October 11, 2026" : "11 de octubre de 2026"}>
    <LP>{en ? "Not a Croissant offers optional text messages about your order. Buying and receiving email updates never requires SMS consent." : "Not a Croissant ofrece SMS opcionales sobre tu pedido. Puedes comprar y recibir avisos por correo sin aceptar SMS."}</LP>
    <section id="availability">
      <LH>{en ? "Service status" : "Estado del servicio"}</LH>
      <LP>{active ? (en ? "Order SMS is active for customers who choose it at checkout." : "Los SMS del pedido están activos para quienes los eligen al completar la compra.") : (en ? "SMS activation is pending. You can record your choice at checkout now. Until the service is approved and activated, order links and updates are sent by email. We do not send pending SMS in bulk when the service is activated." : "La activación de SMS está pendiente. Ya puedes guardar tu elección en el checkout. Hasta que el servicio esté aprobado y activado, los enlaces y avisos del pedido se envían por correo. Al activarlo no enviaremos los SMS pendientes en lote.")}</LP>
    </section>
    <LH>{en ? "How to choose SMS" : "Cómo elegir SMS"}</LH>
    <LP>{en ? "Open the checkout, enter your contact mobile number, and choose the separate optional SMS checkbox next to the contact details. The checkbox starts unchecked on every new visit. The same choice is available when ordering with Zelle. It is saved only when you submit your order. Entering a phone number alone does not subscribe you." : "Abre el checkout, introduce tu móvil de contacto y marca, si quieres, la casilla independiente de SMS junto a los datos de contacto. La casilla empieza desmarcada en cada visita nueva. La misma opción está disponible en pedidos por Zelle. Tu elección se guarda al enviar el pedido. Introducir un teléfono no te suscribe."}</LP>
    <LP><Link href="/app/checkout?step=details#sms-consent">{en ? "Open checkout and optional SMS consent" : "Abrir checkout y consentimiento SMS opcional"}</Link>{" · "}<Link href="/app/order?step=details#sms-consent">{en ? "Open Zelle order form" : "Abrir formulario de pedido por Zelle"}</Link></LP>
    <LP>{en ? "Both forms can be viewed without signing in. Choose your products to complete a purchase; you can leave SMS unchecked." : "Ambos formularios se pueden consultar sin iniciar sesión. Para completar una compra, elige tus productos; puedes dejar SMS desmarcado."}</LP>
    <LH>{en ? "Consent disclosure" : "Texto del consentimiento"}</LH>
    <LP>{smsDisclosure[locale]}</LP>
    {!en && <section lang="en"><LH>English consent disclosure</LH><LP>{smsDisclosure.en}</LP></section>}
    <LH>{en ? "Unsubscribe and get help" : "Darte de baja y obtener ayuda"}</LH>
    <LP>{en ? "Reply STOP to an order SMS to unsubscribe. Reply HELP for help or contact hola@notacroissant.com. Reply START to resume order messages you previously chose. We only send messages about your orders. Frequency varies by order; message and data rates may apply. SMS is not required to buy. Only mobile numbers with the +1 country calling code are supported." : "Responde STOP a un SMS del pedido para darte de baja. Responde HELP para obtener ayuda o escribe a hola@notacroissant.com. Responde START para volver a recibir los avisos de pedidos que elegiste anteriormente. Solo enviamos mensajes sobre tus pedidos. La frecuencia varía según el pedido; pueden aplicarse cargos por mensajes y datos. SMS no es necesario para comprar. Solo admitimos móviles con prefijo +1."}</LP>
    <LP><Link href="/privacy#sms">{en ? "Privacy Policy" : "Política de privacidad"}</Link>{" · "}<Link href="/terms#sms">{en ? "SMS Terms & Conditions" : "Términos y condiciones SMS"}</Link>{" · "}<a href="mailto:hola@notacroissant.com">hola@notacroissant.com</a></LP>
  </LegalPage>;
}

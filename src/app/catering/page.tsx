import Link from "next/link";
import PublicSeoPage from "@/components/PublicSeoPage";
import { getServerLocale } from "@/lib/i18n/server";
import { localeHref, seoMetadata } from "@/lib/seo";
export async function generateMetadata() {
  const locale = await getServerLocale();
  return seoMetadata("/catering", locale, locale === "es" ? "Medialunas para oficinas y eventos en NYC | Not a Croissant" : "Medialunas for Offices & Small Events in NYC | Not a Croissant", locale === "es" ? "Consulta pedidos de medialunas para desayunos de equipo, reuniones y eventos pequeños en Nueva York. Disponibilidad y cantidades sujetas a confirmación." : "Ask about handmade medialunas for team breakfasts, gatherings and small events in New York City. Dates and quantities are subject to confirmation.");
}
export default async function CateringPage() {
  const locale = await getServerLocale();
  const es = locale === "es";
  return <PublicSeoPage locale={locale}>
    <span className="brand-eyebrow">NOT A CROISSANT · NYC</span>
    <h1>{es ? "Una reunión mejor empieza con medialunas." : "Better gatherings start with medialunas."}</h1>
    <p>{es ? "Para un desayuno de equipo, una reunión con amigos o un evento pequeño, cuéntanos qué estás organizando. Revisaremos la fecha, cantidad y recogida o entrega antes de confirmar tu pedido." : "Planning a team breakfast, a gathering with friends or a small event? Tell us what you have in mind. We will review the date, quantities and pickup or delivery arrangements before confirming your order."}</p>
    <h2>{es ? "Hechas a mano. Coordinadas contigo." : "Handmade. Planned with you."}</h2>
    <p>{es ? "Trabajamos con capacidad limitada. No todos los tamaños de evento o zonas de entrega están disponibles. Envía la fecha, número de personas y dirección o zona para que podamos valorar tu solicitud." : "We work with limited capacity. Not every event size or delivery area is available. Include your date, number of guests and address or area so we can review your request."}</p>
    <Link href={localeHref("/#special-orders", locale)} className="btn btn-primary">{es ? "Consultar mi evento" : "Ask about your event"}</Link>
    <p><Link href={localeHref("/medialunas", locale)}>{es ? "Explorar la carta" : "Explore the menu"} →</Link></p>
  </PublicSeoPage>;
}

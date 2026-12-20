import { deliveryCoverageLabel, type DeliveryBorough } from "./deliveryArea";
import { deliveryDaysLabel, deliveryWindowLabel, type DeliverySchedule } from "./serviceSchedule";
import type { Locale } from "./i18n";
import { ORDER_SUPPORT_EMAIL } from "./orderSupport";
import { SEO_ORIGIN, STORE_ID, canonicalUrl } from "./seo";
import { NOT_WHATSAPP_PHONE, waLink } from "./whatsapp";

type Delivery = Omit<DeliverySchedule, "deliveryExceptions"> & { deliveryBoroughs: DeliveryBorough[] };
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function serviceSummary(locale: Locale, schedule: Delivery | null) {
  const es = locale === "es";
  const pickup = es ? "Retiro con reserva en East Harlem, Manhattan." : "Prearranged pickup in East Harlem, Manhattan.";
  if (!schedule || !schedule.deliveryBoroughs.length || !schedule.deliveryDays.length) {
    return pickup + (es ? " Consulta las fechas y opciones disponibles en la tienda." : " Check the shop for available dates and options.");
  }
  const days = deliveryDaysLabel({ deliveryDays: schedule.deliveryDays, deliveryExceptions: {} }, locale);
  const area = deliveryCoverageLabel(schedule, locale);
  const time = deliveryWindowLabel(schedule, locale);
  return pickup + " " + (es ? "Reparto en " : "Delivery in ") + area + " · " + days + " · " + time + ".";
}

/** A preorder business with a separate delivery service, not a walk-in shop.
 * Only use public contact details. Never expose a pickup location or assign
 * the delivery window to business opening hours. */
export function storefrontGraph(locale: Locale, schedule: Delivery | null) {
  const es = locale === "es";
  const store = { "@id": STORE_ID };
  const areaServed = schedule?.deliveryBoroughs.map(name => ({ "@type": "AdministrativeArea", name: name + ", New York City" })) ?? [];
  const delivery = schedule && schedule.deliveryDays.length && areaServed.length ? [{
    "@type": "Service", "@id": SEO_ORIGIN + "/#delivery", provider: store,
    name: es ? "Reparto de medialunas por encargo en Nueva York" : "Preordered medialuna delivery in New York City",
    areaServed, url: canonicalUrl("/app", locale),
    hoursAvailable: {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: schedule.deliveryDays.map(day => "https://schema.org/" + weekdays[day]),
      opens: schedule.deliveryWindowStart, closes: schedule.deliveryWindowEnd,
    },
  }] : [];
  return { "@context": "https://schema.org", "@graph": [
    {
      "@type": "OnlineStore", ...store, name: "Not a Croissant", url: SEO_ORIGIN + "/",
      logo: SEO_ORIGIN + "/icon-512.png", sameAs: ["https://www.instagram.com/notacroissantnyc/"],
      description: (es ? "Medialunas argentinas artesanales por encargo en Nueva York. " : "Handmade Argentine medialunas by preorder in New York City. ") + serviceSummary(locale, schedule),
      email: ORDER_SUPPORT_EMAIL,
      contactPoint: {
        "@type": "ContactPoint", contactType: "customer support", name: "Not a Croissant · WhatsApp",
        url: waLink(NOT_WHATSAPP_PHONE), email: ORDER_SUPPORT_EMAIL, availableLanguage: ["English", "Spanish"],
      },
    },
    { "@type": "WebSite", "@id": SEO_ORIGIN + "/#website", name: "Not a Croissant", url: SEO_ORIGIN + "/", inLanguage: ["en", "es"], publisher: store },
    ...delivery,
  ] };
}

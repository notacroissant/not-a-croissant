"use client";

import { useState } from "react";
import { useCart } from "@/context/CartContext";
import { useStoreConfig, type StoreConfig } from "./useStoreConfig";
import { useAgenda, primerosLibres } from "./useAgenda";
import { usePickupDateLimit } from "./usePickupDateLimit";
import DeliveryAvailability from "./DeliveryAvailability";
import Icon from "./ui/Icon";
import { deliveryCoverageLabel } from "@/lib/deliveryArea";
import { deliveryDaysLabel, deliveryWindowLabel, isServiceDateValid, serviceDateLabel, serviceOrderCutoff } from "@/lib/serviceSchedule";
import { fmtCents } from "@/lib/format";
import { MIN_DELIVERY_MEDIALUNAS } from "@/lib/deliveryMinimum";
import "./delivery-plan.css";

type Locale = "es" | "en";

export function DeliveryServiceNotice({ locale, link = false }: { locale: Locale; link?: boolean }) {
  const store = useStoreConfig();
  const { setFulfillment, setTimeSlot } = useCart();
  if (store.loading || store.error) return <p className="delivery-service-note">{locale === "en" ? "Check delivery availability below · Pickup in East Harlem" : "Comprueba el reparto más abajo · Retiro en East Harlem"}</p>;
  return <div className="delivery-service-note">
    <strong><Icon name="truck" size={18} />Delivery: {deliveryCoverageLabel(store, locale)}</strong>
    <span>{deliveryDaysLabel(store, locale)} · {deliveryWindowLabel(store, locale)}</span>
    <span>{locale === "en" ? "Pickup in East Harlem, Manhattan" : "Retiro en East Harlem, Manhattan"}</span>
    {link && <a href="#delivery-availability" onClick={() => { setFulfillment("delivery"); setTimeSlot("morning"); }}>{locale === "en" ? "Check my address →" : "Comprobar mi dirección →"}</a>}
  </div>;
}

export function DeliveryOrderDeadline({ date, fulfillment, store, locale }: { date: string; fulfillment: string; store: Partial<StoreConfig>; locale: Locale }) {
  const cutoff = serviceOrderCutoff(date, fulfillment, store);
  if (cutoff === null) return null;
  const text = new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-US", {
    weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York",
  }).format(new Date(cutoff));
  return <p className="delivery-plan-deadline">{locale === "en" ? "Order by" : "Pide antes del"} <strong>{text}</strong> · {locale === "en" ? "New York time" : "hora de Nueva York"}</p>;
}

/** Early availability is a guide. The order endpoint rechecks coverage and capacity. */
export default function DeliveryPlan({ locale }: { locale: Locale }) {
  const store = useStoreConfig();
  const { fulfillment, setFulfillment, preferredDate, setPreferredDate, setTimeSlot, lines, catalog } = useCart();
  const [covered, setCovered] = useState(false);
  const { now, minDate } = usePickupDateLimit(fulfillment, store);
  const { dias, cargando, error } = useAgenda(!store.loading && !store.error && store.preordersOpen);
  const dozens = lines.reduce((sum, line) => sum + line.qty * (catalog.find(p => p.id === line.productId)?.dozenFactor ?? 0), 0);
  const availableDates = primerosLibres(
    dias.filter(day => isServiceDateValid(day.fecha, fulfillment, store, now)),
    fulfillment === "delivery" ? Math.max(dozens, MIN_DELIVERY_MEDIALUNAS / 12) : dozens,
    fulfillment === "pickup" ? dias.length : 3,
    minDate,
  );
  const choices = availableDates.slice(0, 3);
  const morePickupDates = fulfillment === "pickup" ? availableDates.slice(3) : [];
  const moreDatesLabel = locale === "en" ? "More pickup dates" : "Más fechas de retiro";
  const choose = (kind: "pickup" | "delivery") => {
    setFulfillment(kind);
    if (kind === "delivery") setTimeSlot("morning");
  };
  const canShowDates = fulfillment === "pickup" || covered;
  return <section id="delivery-availability" className="delivery-plan" aria-labelledby="delivery-plan-title">
    <h2 id="delivery-plan-title">{locale === "en" ? "How would you like your medialunas?" : "¿Cómo quieres recibir tus medialunas?"}</h2>
    <p>{locale === "en" ? "Order any day. Check your delivery or pickup options here." : "Puedes pedir cualquier día. Comprueba aquí tus opciones de entrega o retiro."}</p>
    <div className="delivery-plan-modes" role="group" aria-label={locale === "en" ? "Delivery or pickup" : "Delivery o retiro"}>
      <button type="button" aria-pressed={fulfillment === "delivery"} onClick={() => choose("delivery")}>
        <strong><Icon name="truck" size={20} /> Delivery</strong>
        <span>{deliveryCoverageLabel(store, locale)}</span>
        <small>{deliveryDaysLabel(store, locale)} · {deliveryWindowLabel(store, locale)}</small>
      </button>
      <button type="button" aria-pressed={fulfillment === "pickup"} onClick={() => choose("pickup")}>
        <strong><Icon name="pin" size={20} /> {locale === "en" ? "Pickup" : "Retiro"}</strong>
        <span>East Harlem, Manhattan</span>
        <small>{locale === "en" ? "No delivery fee · See available dates" : "Sin coste de envío · Ver fechas disponibles"}</small>
      </button>
    </div>
    {store.loading ? <p role="status">{locale === "en" ? "Checking availability…" : "Comprobando disponibilidad…"}</p>
      : store.error ? <p role="status">{locale === "en" ? "We couldn't load availability. Reload to try again." : "No pudimos cargar la disponibilidad. Recarga para volver a intentarlo."}</p>
      : !store.preordersOpen ? <p role="status">{store.closedMessage || (locale === "en" ? "Ordering is currently closed." : "Los pedidos están cerrados por ahora.")}</p>
      : <>
        {fulfillment === "delivery" && <>
          <p className="delivery-plan-price"><strong>{fmtCents(store.deliveryFeeCents)} {locale === "en" ? "delivery" : "de envío"}</strong> · {locale === "en" ? "Minimum" : "Mínimo"} {MIN_DELIVERY_MEDIALUNAS} medialunas · {locale === "en" ? "Mix varieties" : "Puedes combinar variedades"}</p>
          <DeliveryAvailability locale={locale} config={store} onAddressEdit={() => setCovered(false)} onAddressChecked={() => { setCovered(true); setTimeSlot("morning"); }} onResult={result => setCovered(result.coverage === "eligible")} onPickup={() => choose("pickup")} />
        </>}
        {canShowDates && <div className="delivery-plan-dates">
          <h3>{locale === "en" ? "Choose an available date" : "Elige una fecha disponible"}</h3>
          {cargando ? <p role="status">{locale === "en" ? "Checking dates…" : "Consultando fechas…"}</p>
            : error ? <p role="status">{locale === "en" ? "We couldn't check dates. Please try again shortly." : "No pudimos consultar las fechas. Inténtalo de nuevo en un momento."}</p>
            : choices.length ? <><div className="delivery-date-buttons">{choices.map(date => <button key={date} type="button" aria-pressed={preferredDate === date} onClick={() => { setPreferredDate(date); if (fulfillment === "delivery") setTimeSlot("morning"); }}>
              <strong>{new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(date + "T12:00:00Z"))}</strong>
              {fulfillment === "delivery" && <small>{deliveryWindowLabel(store, locale)}</small>}
            </button>)}</div>
              {morePickupDates.length > 0 && <select
                className="field delivery-plan-more-dates"
                aria-label={moreDatesLabel}
                value={morePickupDates.includes(preferredDate) ? preferredDate : ""}
                onChange={event => setPreferredDate(event.target.value)}
              >
                <option value="" disabled>{moreDatesLabel}</option>
                {morePickupDates.map(date => <option key={date} value={date}>{serviceDateLabel(date, locale, "weekday")}</option>)}
              </select>}
            </>
              : <p role="status">{locale === "en" ? "No dates available right now. Please check again soon." : "No quedan fechas disponibles por ahora. Vuelve a consultar pronto."}</p>}
          {preferredDate && availableDates.includes(preferredDate) && <DeliveryOrderDeadline date={preferredDate} fulfillment={fulfillment} store={store} locale={locale} />}
          {fulfillment === "delivery" && <small>{locale === "en" ? "We confirm your delivery date before requesting payment." : "Confirmamos la fecha de entrega antes de solicitar el pago."}</small>}
        </div>}
      </>}
  </section>;
}

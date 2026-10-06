"use client";

import TimeSlotPicker from './TimeSlotPicker';
import { deliveryDateWarning, deliveryDaysLabel, isDeliveryDate } from '@/lib/serviceSchedule';
import Link from "next/link";
import { useCart } from "@/context/CartContext";
import { useAgenda, primerosLibres, avisoDeFecha } from "./useAgenda";
import { useStoreConfig, type StoreConfig } from "./useStoreConfig";
import { fmtCents, minPickupDate, isPickupDateValid } from "@/lib/format";
import { MIN_DELIVERY_MEDIALUNAS, deliveryMinimumMissing, deliveryMinimumMessage } from "@/lib/deliveryMinimum";
import { MIN_LEAD_HOURS } from "@/lib/catalog";
import { t as translate, type Locale } from "@/lib/i18n";

/** Location and payment conditions are shared by the shop and checkout. */
export function FulfillmentInfo({ store, locale, zelleOnly = false }: { store: StoreConfig; locale: Locale; zelleOnly?: boolean }) {
  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate(locale, key, vars);
  if (store.loading) return <p className="order-info-note" role="status">{t("ordering.loading")}</p>;
  if (store.error) return <p className="order-info-note" role="status">{t("ordering.unavailable")}</p>;
  return (
    <dl className="order-info-facts">
      <div>
        <dt>{t("ordering.pickup")}</dt>
        <dd>{store.pickupPoints.length ? store.pickupPoints.join(" · ") : t("ordering.pickupCoordinate")}</dd>
        <dd>{zelleOnly ? (locale === "en" ? "Pay by Zelle. Your order is confirmed after your receipt is accepted." : "Pago por Zelle. Confirmamos el pedido al aceptar el comprobante.") : t("ordering.pickupPayment")}</dd>
      </div>
      <div>
        <dt>{t("ordering.delivery", { fee: fmtCents(store.deliveryFeeCents) })}</dt>
        <dd>{locale === 'en' ? 'Regular delivery days' : 'Reparto habitual'}: {deliveryDaysLabel(store, locale)}. {locale === 'en' ? 'Additional dates may be enabled.' : 'Puede haber fechas excepcionales habilitadas.'}</dd>
        <dd>{locale === 'en' ? `Minimum ${MIN_DELIVERY_MEDIALUNAS} medialunas in total. Mix any varieties.` : `Mínimo ${MIN_DELIVERY_MEDIALUNAS} medialunas en total. Puedes combinar variedades.`}</dd>
        <dd>{t("ordering.deliveryCoordinate")}</dd>
      </div>
      {!zelleOnly && store.cardFeePct > 0 && <div><dd>{t("ordering.cardFee", { pct: store.cardFeePct })}</dd></div>}
    </dl>
  );
}

export default function OrderInformation({ store, locale, choose = false }: { store: StoreConfig; locale: Locale; choose?: boolean }) {
  const { qty, catalog, preferredDate, setPreferredDate, fulfillment, setFulfillment, timeSlot, setTimeSlot } = useCart();
  const { dias, cargando, error } = useAgenda(!store.loading && !store.error && store.preordersOpen);
  const dozens = catalog.filter(p => p.active !== false).reduce((n, p) => n + (qty[p.id] || 0) * p.dozenFactor, 0);
  const deliveryMissing = deliveryMinimumMissing(fulfillment, catalog.filter(p => p.active !== false).map(p => ({ qty: qty[p.id] || 0, dozenFactor: p.dozenFactor })));
  const minDate = minPickupDate();
  const dates = primerosLibres(dias.filter(d => fulfillment !== 'delivery' || isDeliveryDate(d.fecha, store)), dozens, 3, minDate);
  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate(locale, key, vars);
  const label = (date: string) => new Date(date + "T12:00:00Z").toLocaleDateString(locale === "en" ? "en-US" : "es-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const warning = deliveryDateWarning(preferredDate, fulfillment, store, locale) || preferredDate && (!isPickupDateValid(preferredDate)
    ? t("ordering.lead", { hours: MIN_LEAD_HOURS }) : avisoDeFecha(dias, preferredDate, dozens, locale));

  return (
    <section className="order-info" aria-label={t("ordering.details")}>
      <h3>{t("ordering.details")}</h3>
      {store.loading ? <p role="status">{t("ordering.loading")}</p>
        : store.error ? <p role="status">{t("ordering.unavailable")}</p>
        : !store.preordersOpen ? <div role="status"><strong>{t("store.closedTitle")}</strong><p>{store.closedMessage}</p></div>
        : <>
          <p className="order-info-note">{t("ordering.lead", { hours: MIN_LEAD_HOURS })}</p>
          {choose && <div className="order-fulfillment" role="group" aria-label={t("ordering.fulfillment")}><button type="button" aria-pressed={fulfillment === 'pickup'} onClick={() => setFulfillment('pickup')}>{t("checkout.pickupTitle")}</button><button type="button" aria-pressed={fulfillment === 'delivery'} onClick={() => setFulfillment('delivery')}>{t("checkout.deliveryTitle")}</button></div>}
          {choose && deliveryMissing > 0 && <p role="status" className="order-info-note">{deliveryMinimumMessage(deliveryMissing, locale)}</p>}
          <strong>{t("ordering.nextDates")}</strong>
          {cargando ? <p role="status">{t("ordering.loadingDates")}</p>
            : error ? <p role="status">{t("ordering.dateUnavailable")}</p>
            : dates.length ? <div className="order-date-options">{dates.map(date => choose
              ? <button key={date} type="button" className="dia-chip" aria-pressed={preferredDate === date} onClick={() => setPreferredDate(date)}>{label(date)}</button>
              : <span key={date} className="dia-chip">{label(date)}</span>)}</div>
            : <p>{t("ordering.noDates")}</p>}
          {choose && <>
            <label className="order-date-label">{t("checkout.preferredDate")}
              <input className="field" type="date" min={minDate} value={preferredDate} onChange={e => setPreferredDate(e.target.value)} />
            </label>
            {warning && <p role="status" style={{ color: "var(--terracotta)", fontWeight: 600 }}>{warning}</p>}
            <TimeSlotPicker value={timeSlot} onChange={setTimeSlot} locale={locale} />
          </>}
          <p className="order-info-note">{t("ordering.dateTentative")}</p>
        </>}
      {!store.loading && !store.error && <FulfillmentInfo store={store} locale={locale} />}
    </section>
  );
}

export function OrderEntry({ locale }: { locale: Locale }) {
  const store = useStoreConfig();
  return <div className="order-entry">
    <OrderInformation store={store} locale={locale} />
    <Link className="btn btn-primary" href="/app">{translate(locale, store.loading || store.error || !store.preordersOpen ? "ordering.catalog" : "ordering.cta")}</Link>
    <p className="order-info-note">{translate(locale, "ordering.browseFirst")}</p>
  </div>;
}

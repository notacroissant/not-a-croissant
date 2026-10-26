"use client";

import Image from "next/image";
import Link from "next/link";
import { useI18n } from "@/context/I18nContext";
import { fmtCents } from "@/lib/format";
import type { Order } from "@/lib/types";
import Icon from "@/components/ui/Icon";
import GuestOrderNotice from "./GuestOrderNotice";
import OrderWhatsAppButton from "./OrderWhatsAppButton";
import styles from "./paidConfirmation.module.css";

/** Presentation only: the parent reconciles Stripe and verifies the paid state. */
export default function PaidConfirmation({ order }: { order: Order }) {
  const { t, locale } = useI18n();
  const date = order.confirmedDate || order.pickupDate;
  const dateObject = date ? new Date(`${date}T12:00:00Z`) : null;
  const dateLabel = dateObject && Number.isFinite(dateObject.getTime())
    ? new Intl.DateTimeFormat(locale === "es" ? "es-US" : "en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(dateObject)
    : date;
  return <div className={styles.page}>
    <section className={styles.card} aria-labelledby="paid-heading">
      <header className={styles.hero}>
        <span className={styles.eyebrow}>{t("confirm.design.tagline")}</span>
        <div className={styles.mascot}><Image src="/mascot.svg" alt="" width={100} height={100} priority /></div>
        <p className={styles.status} role="status"><Icon name="check" size={16} stroke={2.5} />{t("confirm.paidTitle")}</p>
        <h1 id="paid-heading">{t("confirm.design.thanks")}</h1>
      </header>
      <div className={styles.content}>
        <dl className={styles.summary}>
          <div><dt>{t("confirm.design.orderLabel")}</dt><dd>{order.orderNum}</dd></div>
          <div><dt>{t("confirm.design.totalLabel")}</dt><dd>{fmtCents(order.totalCents)}</dd></div>
        </dl>
        <div className={styles.date}>
          <Icon name={order.fulfillment === "delivery" ? "truck" : "calendar"} size={22} />
          <div><strong>{t(order.fulfillment === "delivery" ? "confirm.design.deliveryLabel" : "confirm.design.pickupLabel")}</strong>
            <p>{dateLabel ? <><span>{t(order.confirmedDate ? "confirm.dateConfirmedLabel" : "confirm.datePreferredLabel")}</span> <time dateTime={date || undefined}>{dateLabel}</time></> : t("confirm.design.datePending")}</p>
            {date && !order.confirmedDate && <small>{t("confirm.design.dateNote")}</small>}
          </div>
        </div>
        <div className={styles.next}><h2>{t("confirm.design.nextLabel")}</h2><p>{t(order.fulfillment === "delivery" ? "confirm.design.deliveryNext" : "confirm.design.pickupNext")}</p></div>
        <Link className={`btn btn-primary ${styles.primary}`} href="/app/orders">{t("confirm.viewStatus")}<span aria-hidden="true">→</span></Link>
        <Link className={styles.secondary} href="/app">{t("confirm.keepShopping")}</Link>
      </div>
    </section>
    <div className={styles.support}><GuestOrderNotice orderId={order.id} /><OrderWhatsAppButton orderNum={order.orderNum} compact /></div>
  </div>;
}

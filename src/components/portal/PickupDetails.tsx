"use client";
import { pickupDetailsCopy, type PrivatePickupDetails } from "@/lib/pickupDetails";
import styles from "./pickupDetails.module.css";

export default function PickupDetails({ details, locale }: { details: PrivatePickupDetails; locale: "en" | "es" }) {
  const copy = pickupDetailsCopy(locale);
  return <section className={styles.panel} aria-label={copy.title}>
    <h3>{copy.title}</h3>
    <p className={styles.address}>{details.address}</p>
    <p>{copy.note}</p>
    <a href={details.mapsUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{copy.directions}</a>
  </section>;
}

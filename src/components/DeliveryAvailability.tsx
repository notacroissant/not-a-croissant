"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ensureMaps, mapsEnabled } from "@/lib/maps";
import { coverageConfig, deliveryAreaMessage, type DeliveryAvailabilityResult, type DeliveryCoverageAddress, type DeliveryCoverageConfig } from "@/lib/deliveryArea";
import { clearStoredDeliveryAddress, isDeliveryCoverageAddress, readStoredDeliveryAddress, saveStoredDeliveryAddress } from "@/lib/deliveryAddressSession";
import { deliveryDaysLabel, deliverySchedule, deliveryWindowLabel, type DeliverySchedule } from "@/lib/serviceSchedule";
import styles from "./DeliveryAvailability.module.css";

export type DeliveryAddressDraft = { line1: string; city: string; zip: string };
export type DeliveryAvailabilityProps = {
  locale: "es" | "en";
  config?: Partial<DeliverySchedule> & DeliveryCoverageConfig;
  initialAddress?: DeliveryAddressDraft;
  restoreStoredAddress?: boolean;
  onAddressEdit?: (address: DeliveryAddressDraft) => void;
  onAddressChecked?: (address: DeliveryCoverageAddress) => void;
  onResult?: (result: DeliveryAvailabilityResult) => void;
  onPickup?: () => void;
  continueHref?: string;
  invalidField?: "street" | "zip";
  errorDescriptionId?: string;
};

const EMPTY_ADDRESS: DeliveryAddressDraft = { line1: "", city: "", zip: "" };
const CHECK_TIMEOUT_MS = 10_000;
const MAPS_TIMEOUT_MS = 8_000;
const addressDraft = (address: DeliveryAddressDraft): DeliveryAddressDraft => ({ line1: address.line1, city: address.city, zip: address.zip });
const addressKey = (address: DeliveryAddressDraft) => JSON.stringify([address.line1.trim(), address.city.trim(), address.zip.trim()]);
const hasControlCharacter = (value: string) => Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
function invalidField(address: DeliveryAddressDraft): keyof DeliveryAddressDraft | null {
  if (!address.line1.trim() || address.line1.length > 140 || hasControlCharacter(address.line1)) return "line1";
  if (!address.city.trim() || address.city.length > 80 || hasControlCharacter(address.city)) return "city";
  return /^\d{5}(?:-\d{4})?$/.test(address.zip.trim()) ? null : "zip";
}
function unverified(locale: "es" | "en", message?: string): DeliveryAvailabilityResult {
  return { coverage: "unverified", code: "DELIVERY_AREA_UNVERIFIED", address: null, formattedAddress: null,
    message: message || deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED", locale) };
}
function readResult(value: unknown, ok: boolean, locale: "es" | "en"): DeliveryAvailabilityResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) return unverified(locale);
  const result = value as Record<string, unknown>;
  const message = typeof result.message === "string" && result.message.length <= 600 ? result.message : undefined;
  if (result.coverage === "unverified") return unverified(locale, message);
  if (!ok) return unverified(locale, message);
  const formattedAddress = typeof result.formattedAddress === "string" ? result.formattedAddress.slice(0, 500) : null;
  const address = isDeliveryCoverageAddress(result.address) ? result.address : null;
  if (result.coverage === "eligible" && address) return { coverage: "eligible", code: null, address, formattedAddress,
    message: message || (locale === "en" ? "We deliver to this address. Choose an available date." : "Llegamos a esta dirección. Elige una fecha disponible.") };
  if (result.coverage === "outside" && (result.code === "DELIVERY_OUTSIDE_AREA" || result.code === "DELIVERY_OUTSIDE_NY")) {
    return { coverage: "outside", code: result.code, address, formattedAddress, message: message || deliveryAreaMessage(result.code, locale) };
  }
  return unverified(locale);
}

/** A public, anonymous coverage check. It does not create or reserve an order. */
export default function DeliveryAvailability({ locale, config, initialAddress, restoreStoredAddress = true,
  onAddressEdit, onAddressChecked, onResult, onPickup, continueHref, invalidField: externalInvalidField, errorDescriptionId }: DeliveryAvailabilityProps) {
  const id = useId();
  const [draft, setDraft] = useState<DeliveryAddressDraft>(() => addressDraft(initialAddress ?? EMPTY_ADDRESS));
  const [result, setResult] = useState<DeliveryAvailabilityResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [invalid, setInvalid] = useState<keyof DeliveryAddressDraft | null>(null);
  const [autocompleteOn, setAutocompleteOn] = useState(false);
  const streetRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef(draft);
  const touched = useRef(false);
  const lastExternalKey = useRef<string | null>(null);
  const autoCheckedKey = useRef<string | null>(null);
  const coverageKey = JSON.stringify(coverageConfig(config).deliveryBoroughs);
  const previousCoverageKey = useRef(coverageKey);
  const requestId = useRef(0);
  const pending = useRef<{ controller: AbortController; timer: ReturnType<typeof setTimeout>; key: string } | null>(null);
  const callbacks = useRef({ locale, onAddressEdit, onAddressChecked, onResult });
  callbacks.current = { locale, onAddressEdit, onAddressChecked, onResult };

  const cancelCheck = useCallback(() => {
    requestId.current += 1;
    if (pending.current) {
      pending.current.controller.abort();
      clearTimeout(pending.current.timer);
      pending.current = null;
    }
  }, []);

  const checkAddress = useCallback(async (value: DeliveryAddressDraft) => {
    const field = invalidField(value);
    setInvalid(field);
    if (field) {
      ({ line1: streetRef, city: cityRef, zip: zipRef })[field].current?.focus();
      return;
    }
    const key = addressKey(value);
    if (pending.current?.key === key) return;
    cancelCheck();
    const sequence = requestId.current;
    const requestLocale = callbacks.current.locale;
    const controller = new AbortController();
    setChecking(true);
    setResult(null);
    const publish = (next: DeliveryAvailabilityResult) => {
      if (sequence !== requestId.current) return;
      if (pending.current) clearTimeout(pending.current.timer);
      pending.current = null;
      setChecking(false);
      setResult(next);
      if (next.coverage === "eligible" && next.address) {
        const normalized = addressDraft(next.address);
        draftRef.current = normalized;
        autoCheckedKey.current = addressKey(normalized);
        setDraft(normalized);
        saveStoredDeliveryAddress(next.address);
        callbacks.current.onAddressChecked?.(next.address);
      } else if (next.coverage === "outside") {
        clearStoredDeliveryAddress();
      }
      callbacks.current.onResult?.(next);
    };
    const timer = setTimeout(() => {
      if (sequence !== requestId.current) return;
      controller.abort();
      publish(unverified(requestLocale));
      // A late transport response must not turn a timeout into confirmation.
      requestId.current += 1;
    }, CHECK_TIMEOUT_MS);
    pending.current = { controller, timer, key };
    try {
      const response = await fetch("/api/delivery/availability", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal, cache: "no-store",
        body: JSON.stringify({ line1: value.line1.trim(), city: value.city.trim(), zip: value.zip.trim(), locale: requestLocale }),
      });
      const body: unknown = await response.json().catch(() => null);
      publish(readResult(body, response.ok, requestLocale));
    } catch {
      if (!controller.signal.aborted) publish(unverified(requestLocale));
    }
  }, [cancelCheck]);

  const editAddress = useCallback((value: DeliveryAddressDraft, selected = false) => {
    touched.current = true;
    cancelCheck();
    clearStoredDeliveryAddress();
    autoCheckedKey.current = null;
    draftRef.current = value;
    setDraft(value);
    setResult(null);
    setChecking(false);
    setInvalid(null);
    callbacks.current.onAddressEdit?.(value);
    if (selected && !invalidField(value)) {
      autoCheckedKey.current = addressKey(value);
      void checkAddress(value);
    }
  }, [cancelCheck, checkAddress]);

  useEffect(() => () => {
    cancelCheck();
    // React's effect replay should restart the initial check after cancelling it.
    lastExternalKey.current = null;
    autoCheckedKey.current = null;
  }, [cancelCheck]);

  const initialLine1 = initialAddress?.line1 ?? "";
  const initialCity = initialAddress?.city ?? "";
  const initialZip = initialAddress?.zip ?? "";
  useEffect(() => {
    const external = { line1: initialLine1, city: initialCity, zip: initialZip };
    const externalKey = addressKey(external);
    if (lastExternalKey.current === externalKey || touched.current) return;
    lastExternalKey.current = externalKey;
    const hasInitial = !!(initialLine1 || initialCity || initialZip);
    const restored = !hasInitial && restoreStoredAddress ? readStoredDeliveryAddress() : null;
    const value = restored ? addressDraft(restored) : external;
    const key = addressKey(value);
    if (addressKey(draftRef.current) !== key) {
      cancelCheck();
      draftRef.current = value;
      setDraft(value);
      setResult(null);
      setChecking(false);
      // Props already belong to the parent; do not mark a late profile seed as
      // a customer edit. A local session restore does need to inform the parent.
      if (restored) callbacks.current.onAddressEdit?.(value);
    }
    if (!invalidField(value) && autoCheckedKey.current !== key) {
      autoCheckedKey.current = key;
      void checkAddress(value);
    }
  }, [initialLine1, initialCity, initialZip, restoreStoredAddress, cancelCheck, checkAddress]);

  useEffect(() => {
    if (previousCoverageKey.current === coverageKey) return;
    previousCoverageKey.current = coverageKey;
    cancelCheck();
    setResult(null);
    setChecking(false);
    callbacks.current.onResult?.(unverified(callbacks.current.locale));
    if (!invalidField(draftRef.current)) void checkAddress(draftRef.current);
  }, [coverageKey, cancelCheck, checkAddress]);

  useEffect(() => {
    if (!mapsEnabled() || !streetRef.current) return;
    let cancelled = false;
    let autocomplete: google.maps.places.Autocomplete | null = null;
    let mapsApi: typeof google | null = null;
    const timeout = setTimeout(() => { cancelled = true; setAutocompleteOn(false); }, MAPS_TIMEOUT_MS);
    void ensureMaps().then(g => {
      clearTimeout(timeout);
      if (!g || cancelled || !streetRef.current) return;
      mapsApi = g;
      autocomplete = new g.maps.places.Autocomplete(streetRef.current, {
        fields: ["address_components"], types: ["address"], componentRestrictions: { country: ["us"] },
      });
      setAutocompleteOn(true);
      autocomplete.addListener("place_changed", () => {
        const components = autocomplete?.getPlace().address_components;
        if (!components?.length || cancelled) return;
        const part = (name: string) => components.find(component => component.types.includes(name))?.long_name || "";
        const typedNumber = draftRef.current.line1.match(/^\s*(\d+(?:-\d+)?[a-z]?)\s+/i)?.[1]?.toLowerCase();
        const selectedNumber = part("street_number").trim().toLowerCase();
        // A still-visible prediction can belong to an earlier query. Keep the
        // completed house number the customer typed, including Queens numbers.
        if (typedNumber && selectedNumber && typedNumber !== selectedNumber) {
          // Google may already have replaced the input's DOM value directly.
          if (streetRef.current) streetRef.current.value = draftRef.current.line1;
          return;
        }
        const line1 = [part("street_number"), part("route")].filter(Boolean).join(" ");
        if (!line1) return;
        editAddress({ line1, city: part("locality") || part("sublocality_level_1") || part("sublocality") || part("postal_town"), zip: part("postal_code") }, true);
      });
    }).catch(() => { if (!cancelled) setAutocompleteOn(false); clearTimeout(timeout); });
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      if (autocomplete && mapsApi) mapsApi.maps.event.clearInstanceListeners(autocomplete);
    };
  }, [editAddress]);

  const en = locale === "en";
  const errorText = invalid === "zip" ? (en ? "Enter a valid ZIP code." : "Escribe un código postal válido.")
    : invalid === "city" ? (en ? "Enter the city or borough." : "Escribe la ciudad o el borough.")
      : (en ? "Enter the street and building number." : "Escribe la calle y el número.");
  const schedule = deliverySchedule(config);
  return <div className={styles.card} aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`} className={styles.title}>{en ? "Check delivery to your address" : "Comprueba si llegamos a tu dirección"}</h3>
    <div className={styles.fields}>
      <label className={styles.street} htmlFor={`${id}-street`}>
        <span>{en ? "Street and building number" : "Calle y número"}</span>
        <input id={`${id}-street`} ref={streetRef} name="delivery-street-address" data-checkout-field="street" type="text" maxLength={140}
          autoComplete="section-delivery-check shipping address-line1" value={draft.line1}
          onChange={event => editAddress({ ...draftRef.current, line1: event.target.value })}
          aria-invalid={invalid === "line1" || externalInvalidField === "street" || undefined}
          aria-describedby={[`${id}-hint`, invalid === "line1" ? `${id}-error` : "", externalInvalidField === "street" ? errorDescriptionId : ""].filter(Boolean).join(" ")} />
      </label>
      <label htmlFor={`${id}-city`}>
        <span>{en ? "City / borough" : "Ciudad / borough"}</span>
        <input id={`${id}-city`} ref={cityRef} name="delivery-city" data-checkout-field="city" type="text" maxLength={80}
          autoComplete="section-delivery-check shipping address-level2" value={draft.city}
          onChange={event => editAddress({ ...draftRef.current, city: event.target.value })}
          aria-invalid={invalid === "city" || undefined} aria-describedby={invalid === "city" ? `${id}-error` : undefined} />
      </label>
      <label htmlFor={`${id}-zip`}>
        <span>{en ? "ZIP code" : "Código postal (ZIP)"}</span>
        <input id={`${id}-zip`} ref={zipRef} name="delivery-postal-code" data-checkout-field="zip" type="text" inputMode="numeric" maxLength={10}
          autoComplete="section-delivery-check shipping postal-code" value={draft.zip}
          onChange={event => editAddress({ ...draftRef.current, zip: event.target.value })}
          aria-invalid={invalid === "zip" || externalInvalidField === "zip" || undefined}
          aria-describedby={[invalid === "zip" ? `${id}-error` : "", externalInvalidField === "zip" ? errorDescriptionId : ""].filter(Boolean).join(" ") || undefined} />
      </label>
    </div>
    <p id={`${id}-hint`} className={styles.hint}>{autocompleteOn
      ? en ? "Choose an address suggestion or enter the three fields yourself." : "Elige una sugerencia o completa los tres campos manualmente."
      : en ? "Enter the street, city and ZIP code to check delivery." : "Completa calle, ciudad y ZIP para comprobar el reparto."}</p>
    {invalid && <p id={`${id}-error`} role="alert" className={styles.validation}>{errorText}</p>}
    <button className={styles.check} type="button" disabled={checking} onClick={() => void checkAddress(draftRef.current)}>
      {checking ? en ? "Checking address…" : "Comprobando dirección…"
        : result?.coverage === "unverified" ? en ? "Try again" : "Volver a intentar"
          : result ? en ? "Check again" : "Volver a comprobar" : en ? "Check delivery" : "Comprobar reparto"}
    </button>
    <div className={styles.live} aria-live="polite" aria-atomic="true" aria-busy={checking}>
      {checking && <p role="status" className={styles.hint}>{en ? "Checking coverage for this address…" : "Consultando la cobertura para esta dirección…"}</p>}
      {result && <div role="status" className={styles.result} data-coverage={result.coverage}>
        <strong>{result.coverage === "eligible" ? en ? "We deliver to your address" : "Llegamos a tu dirección"
          : result.coverage === "outside" ? en ? "This address is outside our delivery area" : "Esta dirección está fuera de la zona de reparto"
            : en ? "We couldn't verify this address yet" : "Todavía no pudimos comprobar esta dirección"}</strong>
        <p>{result.message}</p>
        {result.coverage === "eligible" && <>
          <p className={styles.address}>{result.formattedAddress || `${result.address!.line1}, ${result.address!.city}, ${result.address!.zip}`}</p>
          <small>{deliveryDaysLabel(schedule, locale)} · {deliveryWindowLabel(schedule, locale)}</small>
          {continueHref && <Link href={continueHref} className={styles.continue}>{en ? "Continue with this address" : "Continuar con esta dirección"}</Link>}
        </>}
      </div>}
    </div>
    {onPickup ? <button type="button" className={styles.pickup} onClick={onPickup}>
      {en ? "Choose pickup in East Harlem" : "Prefiero retirar en East Harlem"}
    </button> : <p className={styles.hint}>{en ? "Pickup is also available in East Harlem, Manhattan." : "También puedes elegir retiro en East Harlem, Manhattan."}</p>}
  </div>;
}

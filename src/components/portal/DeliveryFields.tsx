"use client";

import { useEffect, useId, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ensureMaps, mapsEnabled } from "@/lib/maps";
import { useI18n } from "@/context/I18nContext";
import { useAuth } from "@/context/AuthContext";
import { IconLabel } from "@/components/ui/Icon";
import { checkoutAddressCopy, checkoutAddressIssue } from "@/lib/checkoutGuidance";
import { deliveryAreaMessage, isNewYorkState, type DeliveryAreaIssue } from "@/lib/deliveryArea";

const AddressMapPicker = dynamic(() => import("./AddressMapPicker"), {
  ssr: false,
  loading: () => <div className="skeleton" style={{ height: 160, borderRadius: 14 }} />,
});

export interface AddrState {
  line1: string;
  line2: string;
  city: string;
  zip: string;
  instructions: string;
  lat: number | null;
  lng: number | null;
}

export const EMPTY_ADDR: AddrState = {
  line1: "", line2: "", city: "New York", zip: "", instructions: "", lat: null, lng: null,
};

function pick(components: google.maps.GeocoderAddressComponent[], type: string) {
  return components.find((c) => c.types.includes(type));
}

export default function DeliveryFields({ addr, setAddr, onAddressEdit, phone, setPhone, showError, showPhone = true, invalidField, errorDescriptionId }: {
  addr: AddrState;
  setAddr: (updater: (a: AddrState) => AddrState) => void;
  /** User input or a selected place/pin; automatic geocoding is not an edit. */
  onAddressEdit?: () => void;
  phone: string;
  setPhone: (v: string) => void;
  showError: boolean;
  showPhone?: boolean;
  invalidField?: "street" | "zip";
  errorDescriptionId?: string;
}) {
  const { t, locale } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const requiredId = useId();
  const { getToken } = useAuth();
  const [autocompleteOn, setAutocompleteOn] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [notFound, setNotFound] = useState("");
  const [comoLaEscribeGoogle, setComoLaEscribeGoogle] = useState("");
  const [mapExpanded, setMapExpanded] = useState(false);
  const confirmed = addr.lat != null && addr.lng != null;
  const hasText = addr.line1.trim() !== "" && addr.city.trim() !== "" && addr.zip.trim() !== "";
  const previewIssue = checkoutAddressIssue({ error: notFound });
  const previewMessage = previewIssue ? checkoutAddressCopy(previewIssue, locale).message : notFound;

  useEffect(() => {
    if (!mapsEnabled() || !inputRef.current) return;
    let ac: google.maps.places.Autocomplete | null = null;
    let cancelled = false;
    ensureMaps().then((g) => {
      if (!g || cancelled || !inputRef.current) return;
      ac = new g.maps.places.Autocomplete(inputRef.current, {
        fields: ["address_components", "geometry"], types: ["address"], componentRestrictions: { country: ["us"] },
      });
      setAutocompleteOn(true);
      ac.addListener("place_changed", () => {
        if (cancelled) return;
        const place = ac!.getPlace();
        const comps = place.address_components ?? [];
        const streetNo = pick(comps, "street_number")?.long_name ?? "";
        const route = pick(comps, "route")?.long_name ?? "";
        const city = pick(comps, "locality")?.long_name ?? pick(comps, "sublocality")?.long_name ?? pick(comps, "postal_town")?.long_name ?? "";
        const zip = pick(comps, "postal_code")?.long_name ?? "";
        const loc = place.geometry?.location;
        const state = pick(comps, "administrative_area_level_1")?.short_name;
        setNotFound(state && !isNewYorkState(state) ? deliveryAreaMessage("DELIVERY_OUTSIDE_NY", locale) : "");
        setComoLaEscribeGoogle("");
        onAddressEdit?.();
        setAddr(a => ({ ...a,
          line1: [streetNo, route].filter(Boolean).join(" ") || a.line1,
          city: city || a.city, zip: zip || a.zip,
          lat: loc ? loc.lat() : null, lng: loc ? loc.lng() : null,
        }));
      });
    }).catch(() => { if (!cancelled) setAutocompleteOn(false); });
    return () => {
      cancelled = true;
      if (ac) google.maps.event.clearInstanceListeners(ac);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // This preview is optional. The authenticated order endpoint remains the
  // authoritative validation; an unavailable SDK must not prevent manual entry.
  useEffect(() => {
    if (!mapsEnabled() || confirmed || !hasText) { setGeocoding(false); return; }
    let cancelled = false;
    setGeocoding(true);
    const timer = setTimeout(async () => {
      try {
        const token = await getToken();
        if (!token || cancelled) return;
        const res = await fetch("/api/direccion", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ line1: addr.line1, city: addr.city, zip: addr.zip }),
        });
        if (!res.ok) { if (!cancelled) setNotFound(""); return; }
        const data = await res.json().catch(() => null) as {
          comprobada?: boolean; precision?: string; problema?: string; formateada?: string;
          lat?: number; lng?: number; line1?: string; city?: string; zip?: string;
          areaIssue?: DeliveryAreaIssue | null;
        } | null;
        if (cancelled) return;
        if (!data || data.comprobada !== true) { setNotFound(""); return; }
        if (data.precision === "exacta" && typeof data.lat === "number" && typeof data.lng === "number") {
          setNotFound(data.areaIssue ? deliveryAreaMessage(data.areaIssue, locale) : ""); setComoLaEscribeGoogle(data.formateada ?? "");
          setAddr(a => ({ ...a, line1: data.line1 || a.line1, city: data.city || a.city, zip: data.zip || a.zip, lat: data.lat!, lng: data.lng! }));
        } else {
          setComoLaEscribeGoogle(""); setNotFound(data.problema || t("delivery.notFound"));
        }
      } catch { if (!cancelled) setNotFound(""); }
      finally { if (!cancelled) setGeocoding(false); }
    }, 700);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addr.line1, addr.city, addr.zip, confirmed, hasText]);

  const updText = (key: "line1" | "city" | "zip") => (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setComoLaEscribeGoogle(""); setNotFound("");
    onAddressEdit?.();
    setAddr(a => ({ ...a, [key]: value, lat: null, lng: null }));
  };
  const upd = (key: "line2" | "instructions") => (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    onAddressEdit?.(); setAddr(a => ({ ...a, [key]: value }));
  };
  const fieldLabel = { display: "grid", gap: 5, fontSize: 13, fontWeight: 600, minWidth: 0 };

  return <div className="nac-rise" style={{ flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
    <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)" }}>{t("delivery.addressTitle")}</div>
    <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
      {locale === "en" ? "Delivery only within New York State. Availability is confirmed before payment." : "Delivery solo dentro del estado de Nueva York. Confirmamos la disponibilidad antes del pago."}
    </p>
    <label style={fieldLabel}>{t("delivery.street")}
      <input ref={inputRef} data-checkout-field="street" aria-label={t("delivery.street")} className="field"
        placeholder={autocompleteOn ? t("delivery.searchGoogle") : t("delivery.street")} value={addr.line1}
        onChange={updText("line1")} autoComplete="address-line1" aria-required="true"
        aria-invalid={invalidField === "street" || showError && !addr.line1.trim()}
        aria-describedby={invalidField === "street" ? errorDescriptionId : showError && !addr.line1.trim() ? requiredId : undefined} />
    </label>
    <label style={fieldLabel}>{t("delivery.unitOpt")}<input className="field" aria-label={t("delivery.unitOpt")} autoComplete="address-line2" placeholder={t("delivery.unitOpt")} value={addr.line2} onChange={upd("line2")} /></label>
    <div style={{ display: "flex", gap: 8 }}>
      <label style={{ ...fieldLabel, flex: 2 }}>{t("delivery.city")}<input className="field" data-checkout-field="city" aria-label={t("delivery.city")} autoComplete="address-level2" placeholder={t("delivery.city")} value={addr.city} onChange={updText("city")} aria-required="true" aria-invalid={showError && !addr.city.trim()} aria-describedby={showError && !addr.city.trim() ? requiredId : undefined} /></label>
      <label style={{ ...fieldLabel, flex: 1 }}>{t("delivery.zip")}<input className="field" data-checkout-field="zip" aria-label={t("delivery.zip")} autoComplete="postal-code" placeholder={t("delivery.zip")} value={addr.zip} onChange={updText("zip")} inputMode="numeric" aria-required="true" aria-invalid={invalidField === "zip" || showError && !addr.zip.trim()} aria-describedby={invalidField === "zip" ? errorDescriptionId : showError && !addr.zip.trim() ? requiredId : undefined} /></label>
    </div>
    {showPhone && <label style={fieldLabel}>{t("delivery.contactPhone")}<input className="field" type="tel" data-checkout-field="phone" aria-label={t("delivery.contactPhone")} autoComplete="tel" placeholder={t("delivery.contactPhone")} value={phone} onChange={event => setPhone(event.target.value)} aria-required="true" aria-invalid={showError && !phone.trim()} /></label>}
    <label style={fieldLabel}>{t("delivery.driverInstructions")}<input className="field" placeholder={t("delivery.driverInstructions")} value={addr.instructions} onChange={upd("instructions")} /></label>

    {mapsEnabled() && hasText && <>
      {notFound ? <div role="alert" style={{ fontSize: 12, color: "var(--terracotta)", lineHeight: 1.45 }}><IconLabel name="alert" size={13}>{locale === "en" ? "Check this address" : "Revisa esta dirección"}</IconLabel><p style={{ margin: "4px 0" }}>{previewMessage}</p></div>
        : confirmed ? <div style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.45 }}>
        <IconLabel name="pin" size={13}>{locale === "en" ? "Location found on the map" : "Ubicación encontrada en el mapa"}</IconLabel>
        {comoLaEscribeGoogle && <div style={{ fontWeight: 400, color: "var(--text-faint)", marginTop: 2 }}>{comoLaEscribeGoogle}</div>}
      </div> : geocoding ? <div style={{ fontSize: 12, color: "var(--text-faint)" }}><IconLabel name="search" size={12}>{t("delivery.locating")}</IconLabel></div>
        : <p style={{ fontSize: 12, color: "var(--text-faint)", lineHeight: 1.45, margin: 0 }}>{locale === "en" ? "You can enter your address manually. We'll check it when you submit and confirm delivery before requesting payment." : "Puedes escribir la dirección manualmente. La comprobaremos al enviar el pedido y confirmaremos la entrega antes de solicitar el pago."}</p>}
      {confirmed && !notFound && addr.lat != null && addr.lng != null && <details open={mapExpanded} onToggle={event => setMapExpanded(event.currentTarget.open)}>
        <summary style={{ fontSize: 12, padding: "10px 0", cursor: "pointer" }}>{locale === "en" ? "View map (optional)" : "Ver mapa (opcional)"}</summary>
        {mapExpanded && <AddressMapPicker lat={addr.lat} lng={addr.lng} onChange={(lat, lng) => { onAddressEdit?.(); setAddr(a => ({ ...a, lat, lng })); }} />}
      </details>}
    </>}
    {showError && <div id={requiredId} className="quick-inline-error" style={{ fontSize: 12, color: "var(--terracotta)" }}>{!hasText || !phone.trim() ? t("delivery.errFields") : t("delivery.errConfirm")}</div>}
  </div>;
}

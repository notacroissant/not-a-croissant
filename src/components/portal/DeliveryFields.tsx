"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ensureMaps, geocodeAddress, mapsEnabled } from "@/lib/maps";
import { useI18n } from "@/context/I18nContext";
import { IconLabel } from "@/components/ui/Icon";

// The map picker pulls in the Google Maps loader — load it only when Maps is
// enabled and the customer has started typing an address.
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
  line1: "",
  line2: "",
  city: "New York",
  zip: "",
  instructions: "",
  lat: null,
  lng: null,
};

function pick(components: google.maps.GeocoderAddressComponent[], type: string) {
  return components.find((c) => c.types.includes(type));
}

export default function DeliveryFields({
  addr,
  setAddr,
  phone,
  setPhone,
  showError,
}: {
  addr: AddrState;
  setAddr: (updater: (a: AddrState) => AddrState) => void;
  phone: string;
  setPhone: (v: string) => void;
  showError: boolean;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [autocompleteOn, setAutocompleteOn] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const confirmed = addr.lat != null && addr.lng != null;
  const hasText = addr.line1.trim() !== "" && addr.city.trim() !== "" && addr.zip.trim() !== "";

  // Places autocomplete on the street field — a selection fills everything + coords.
  useEffect(() => {
    if (!mapsEnabled() || !inputRef.current) return;
    let ac: google.maps.places.Autocomplete | null = null;
    let cancelled = false;

    ensureMaps().then((g) => {
      if (!g || cancelled || !inputRef.current) return;
      ac = new g.maps.places.Autocomplete(inputRef.current, {
        fields: ["address_components", "geometry"],
        types: ["address"],
        componentRestrictions: { country: ["us"] },
      });
      setAutocompleteOn(true);
      ac.addListener("place_changed", () => {
        const place = ac!.getPlace();
        const comps = place.address_components ?? [];
        const streetNo = pick(comps, "street_number")?.long_name ?? "";
        const route = pick(comps, "route")?.long_name ?? "";
        const city =
          pick(comps, "locality")?.long_name ??
          pick(comps, "sublocality")?.long_name ??
          pick(comps, "postal_town")?.long_name ??
          "";
        const zip = pick(comps, "postal_code")?.long_name ?? "";
        const loc = place.geometry?.location;
        setNotFound(false);
        setAddr((a) => ({
          ...a,
          line1: [streetNo, route].filter(Boolean).join(" ") || a.line1,
          city: city || a.city,
          zip: zip || a.zip,
          lat: loc ? loc.lat() : a.lat,
          lng: loc ? loc.lng() : a.lng,
        }));
      });
    });

    return () => {
      cancelled = true;
      if (ac) google.maps.event.clearInstanceListeners(ac);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the address isn't confirmed yet but the fields are filled (e.g. typed by hand),
  // geocode it with Google after a short debounce so we always get real coordinates.
  useEffect(() => {
    if (!mapsEnabled() || confirmed || !hasText) return;
    const q = `${addr.line1}, ${addr.city} ${addr.zip}`;
    setGeocoding(true);
    const t = setTimeout(async () => {
      const res = await geocodeAddress(q);
      setGeocoding(false);
      if (res) {
        setNotFound(false);
        setAddr((a) => ({ ...a, lat: res.lat, lng: res.lng }));
      } else {
        setNotFound(true);
      }
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addr.line1, addr.city, addr.zip, confirmed, hasText]);

  // Editing an address text field un-confirms the location so it re-geocodes.
  const updText = (k: "line1" | "city" | "zip") => (e: React.ChangeEvent<HTMLInputElement>) =>
    setAddr((a) => ({ ...a, [k]: e.target.value, lat: null, lng: null }));
  const upd = (k: "line2" | "instructions") => (e: React.ChangeEvent<HTMLInputElement>) =>
    setAddr((a) => ({ ...a, [k]: e.target.value }));

  return (
    // Mounts the moment delivery is chosen — a whole block of fields and a map
    // landing at once. It arrives instead of appearing. (It stays conditionally
    // mounted on purpose: the map is loaded on demand and shouldn't load for
    // somebody who is picking up.)
    <div className="nac-rise" style={{ flex: "none", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgb(var(--ink-rgb) / .55)" }}>
        {t("delivery.addressTitle")}
      </div>
      <input
        ref={inputRef}
        className="field"
        placeholder={autocompleteOn ? t("delivery.searchGoogle") : t("delivery.street")}
        value={addr.line1}
        onChange={updText("line1")}
        autoComplete="off"
      />
      <input className="field" placeholder={t("delivery.unitOpt")} value={addr.line2} onChange={upd("line2")} />
      <div style={{ display: "flex", gap: 8 }}>
        <input className="field" style={{ flex: 2 }} placeholder={t("delivery.city")} value={addr.city} onChange={updText("city")} />
        <input className="field" style={{ flex: 1 }} placeholder={t("delivery.zip")} value={addr.zip} onChange={updText("zip")} inputMode="numeric" />
      </div>
      <input className="field" type="tel" placeholder={t("delivery.contactPhone")} value={phone} onChange={(e) => setPhone(e.target.value)} />
      <input className="field" placeholder={t("delivery.driverInstructions")} value={addr.instructions} onChange={upd("instructions")} />

      {/* Location confirmation */}
      {mapsEnabled() && hasText && (
        <>
          {confirmed ? (
            <div style={{ fontSize: 12, color: "#2e7d32", fontWeight: 600 }}>
              {t("delivery.locationConfirmed")}
            </div>
          ) : geocoding ? (
            <div style={{ fontSize: 12, color: "rgb(var(--ink-rgb) / .6)" }}><IconLabel name="search" size={12}>{t("delivery.locating")}</IconLabel></div>
          ) : notFound ? (
            <div style={{ fontSize: 12, color: "var(--terracotta)" }}>
              {t("delivery.notFound")}
            </div>
          ) : null}
          {confirmed && addr.lat != null && addr.lng != null && (
            <AddressMapPicker
              lat={addr.lat}
              lng={addr.lng}
              onChange={(lat, lng) => setAddr((a) => ({ ...a, lat, lng }))}
            />
          )}
        </>
      )}

      {showError && (
        <div style={{ fontSize: 11.5, color: "var(--terracotta)" }}>
          {!hasText || !phone.trim()
            ? t("delivery.errFields")
            : t("delivery.errConfirm")}
        </div>
      )}
    </div>
  );
}

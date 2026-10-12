"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ensureMaps, mapsEnabled } from "@/lib/maps";
import { useI18n } from "@/context/I18nContext";
import { useAuth } from "@/context/AuthContext";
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
  onAddressEdit,
  phone,
  setPhone,
  showError,
  showPhone = true,
}: {
  addr: AddrState;
  setAddr: (updater: (a: AddrState) => AddrState) => void;
  /** User input or a selected place/pin; automatic geocoding is not an edit. */
  onAddressEdit?: () => void;
  phone: string;
  setPhone: (v: string) => void;
  showError: boolean;
  showPhone?: boolean;
}) {
  const { t, locale } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const { getToken } = useAuth();
  const [autocompleteOn, setAutocompleteOn] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [notFound, setNotFound] = useState("");
  /** Cómo la escribe Google, para enseñársela y que la reconozca. */
  const [comoLaEscribeGoogle, setComoLaEscribeGoogle] = useState("");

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
        if (cancelled) return;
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
        setNotFound("");
        onAddressEdit?.();
        setAddr((a) => ({
          ...a,
          line1: [streetNo, route].filter(Boolean).join(" ") || a.line1,
          city: city || a.city,
          zip: zip || a.zip,
          lat: loc ? loc.lat() : a.lat,
          lng: loc ? loc.lng() : a.lng,
        }));
      });
    }).catch(() => {
      // Keep manual address entry available if the browser Maps SDK is blocked.
      if (!cancelled) setAutocompleteOn(false);
    });

    return () => {
      cancelled = true;
      if (ac) google.maps.event.clearInstanceListeners(ac);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * La dirección escrita a mano se comprueba CONTRA EL SERVIDOR, no contra el
   * navegador.
   *
   * Antes se geocodificaba aquí mismo y se cogía el primer resultado: Google
   * casi siempre devuelve algo, así que "Grand St" sin número pasaba con las
   * coordenadas del centro de la calle y el pedido salía a reparto apuntando a
   * media cuadra. Ahora contesta el servidor, que además mira la PRECISIÓN de
   * lo que devolvió Google, y sólo hay coordenadas cuando la dirección es un
   * portal de verdad.
   *
   * Es la misma comprobación que se vuelve a hacer al crear el pedido. Aquí
   * está para que el aviso llegue antes de pagar y no con la tarjeta en la mano.
   */
  useEffect(() => {
    if (!mapsEnabled() || confirmed || !hasText) return;
    let cancelado = false;
    setGeocoding(true);
    // No se llama `t`: ese nombre ya es el del traductor en este componente, y
    // dentro del efecto lo tapaba — el mensaje de respaldo llamaba al reloj.
    const espera = setTimeout(async () => {
      try {
        const token = await getToken();
        if (!token || cancelado) return;
        const res = await fetch("/api/direccion", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ line1: addr.line1, city: addr.city, zip: addr.zip }),
        });
        if (!res.ok) {
          if (!cancelado) setNotFound("");
          return;
        }
        const d = (await res.json().catch(() => null)) as
          | { comprobada?: boolean; precision?: string; problema?: string; formateada?: string; lat?: number; lng?: number; line1?: string; city?: string; zip?: string }
          | null;
        if (cancelado) return;
        // Sin comprobación —apagada, sin cuota, sin red— no se castiga a quien
        // está comprando: se deja seguir con lo que escribió.
        if (!d || d.comprobada !== true) {
          setNotFound("");
          return;
        }
        if (d.precision === "exacta" && typeof d.lat === "number" && typeof d.lng === "number") {
          setNotFound("");
          setComoLaEscribeGoogle(d.formateada ?? "");
          setAddr((a) => ({
            ...a,
            line1: d.line1 || a.line1,
            city: d.city || a.city,
            zip: d.zip || a.zip,
            lat: d.lat!,
            lng: d.lng!,
          }));
        } else {
          setComoLaEscribeGoogle("");
          setNotFound(d.problema || t("delivery.notFound"));
        }
      } catch {
        // A failed preview does not prevent the protected order endpoint from
        // checking the address when the customer submits their delivery request.
        if (!cancelado) setNotFound("");
      } finally {
        if (!cancelado) setGeocoding(false);
      }
    }, 700);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addr.line1, addr.city, addr.zip, confirmed, hasText]);

  // Editing an address text field un-confirms the location so it re-geocodes.
  const updText = (k: "line1" | "city" | "zip") => (e: React.ChangeEvent<HTMLInputElement>) => {
    setComoLaEscribeGoogle("");
    onAddressEdit?.();
    setAddr((a) => ({ ...a, [k]: e.target.value, lat: null, lng: null }));
  };
  const upd = (k: "line2" | "instructions") => (e: React.ChangeEvent<HTMLInputElement>) => {
    onAddressEdit?.();
    setAddr((a) => ({ ...a, [k]: e.target.value }));
  };

  return (
    // Mounts the moment delivery is chosen — a whole block of fields and a map
    // landing at once. It arrives instead of appearing. (It stays conditionally
    // mounted on purpose: the map is loaded on demand and shouldn't load for
    // somebody who is picking up.)
    <div className="nac-rise" style={{ flex: "none", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)" }}>
        {t("delivery.addressTitle")}
      </div>
      <input
        ref={inputRef}
        data-checkout-field="street"
        aria-label={t("delivery.street")}
        className="field"
        placeholder={autocompleteOn ? t("delivery.searchGoogle") : t("delivery.street")}
        value={addr.line1}
        onChange={updText("line1")}
        autoComplete="address-line1"
      />
      <input className="field" aria-label={t("delivery.unitOpt")} autoComplete="address-line2" placeholder={t("delivery.unitOpt")} value={addr.line2} onChange={upd("line2")} />
      <div style={{ display: "flex", gap: 8 }}>
        <input className="field" data-checkout-field="city" aria-label={t("delivery.city")} autoComplete="address-level2" style={{ flex: 2 }} placeholder={t("delivery.city")} value={addr.city} onChange={updText("city")} />
        <input className="field" data-checkout-field="zip" aria-label={t("delivery.zip")} autoComplete="postal-code" style={{ flex: 1 }} placeholder={t("delivery.zip")} value={addr.zip} onChange={updText("zip")} inputMode="numeric" />
      </div>
      {showPhone && <input className="field" type="tel" data-checkout-field="phone" aria-label={t("delivery.contactPhone")} autoComplete="tel" placeholder={t("delivery.contactPhone")} value={phone} onChange={(e) => setPhone(e.target.value)} />}
      <input className="field" placeholder={t("delivery.driverInstructions")} value={addr.instructions} onChange={upd("instructions")} />

      {/* Location confirmation */}
      {mapsEnabled() && hasText && (
        <>
          {confirmed ? (
            <div style={{ fontSize: 12, color: "#2e7d32", fontWeight: 600, lineHeight: 1.45 }}>
              {t("delivery.locationConfirmed")}
              {/* Como la escribe Google, para que la reconozca de un vistazo.
                  "Confirmada" a secas obliga a fiarse; enseñándola, un número
                  cambiado se ve antes de pagar y no en la puerta. */}
              {comoLaEscribeGoogle && (
                <div style={{ fontWeight: 400, color: "var(--text-faint)", marginTop: 2 }}>{comoLaEscribeGoogle}</div>
              )}
            </div>
          ) : geocoding ? (
            <div style={{ fontSize: 12, color: "var(--text-faint)" }}><IconLabel name="search" size={12}>{t("delivery.locating")}</IconLabel></div>
          ) : notFound ? (
            <div style={{ fontSize: 12, color: "var(--terracotta)", lineHeight: 1.45 }}>{notFound}</div>
          ) : <p style={{ fontSize: 12, color: "var(--text-faint)", lineHeight: 1.45, margin: 0 }}>
            {locale === "en"
              ? "You can enter your address manually. We'll check it when you submit and confirm delivery before requesting payment."
              : "Puedes escribir la dirección manualmente. La comprobaremos al enviar el pedido y confirmaremos la entrega antes de solicitar el pago."}
          </p>}
          {confirmed && addr.lat != null && addr.lng != null && (
            <AddressMapPicker
              lat={addr.lat}
              lng={addr.lng}
              onChange={(lat, lng) => {
                onAddressEdit?.();
                setAddr((a) => ({ ...a, lat, lng }));
              }}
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


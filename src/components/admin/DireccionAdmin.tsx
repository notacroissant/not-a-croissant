"use client";

import { useEffect, useRef, useState } from "react";
import { ensureMaps, mapsEnabled } from "@/lib/maps";
import { useAuth } from "@/context/AuthContext";
import { IconLabel } from "@/components/ui/Icon";
import { deliveryAreaMessage, type DeliveryAreaIssue } from "@/lib/deliveryArea";
import "./direccionAdmin.css";

export interface AddrAdmin {
  line1: string;
  line2: string;
  city: string;
  zip: string;
  instructions: string;
}

function pick(comps: google.maps.GeocoderAddressComponent[], tipo: string) {
  return comps.find((c) => c.types.includes(tipo));
}

/**
 * La dirección al crear o editar un pedido en el panel.
 *
 * Los pedidos de Instagram y de boca a boca se cargan aquí, escribiendo lo que
 * dictó alguien por teléfono. Era el único sitio donde la dirección no pasaba
 * por ningún lado: ni autocompletado, ni comprobación, ni coordenadas. Un
 * número mal oído se descubría con el repartidor parado en la calle.
 *
 * Dos cosas, y la segunda es la que importa:
 *
 * 1. **Autocompletado** en la calle, como en la tienda. Se elige una sugerencia
 *    y se rellenan ciudad y código postal solos.
 * 2. Comprobación previa como ayuda. La ruta del servidor vuelve a verificar
 *    que la dirección esté en Nueva York al guardar. La entrada manual sigue
 *    disponible cuando el buscador no carga.
 */
export default function DireccionAdmin({
  addr,
  setAddr,
}: {
  addr: AddrAdmin;
  setAddr: (f: (a: AddrAdmin) => AddrAdmin) => void;
}) {
  const { getToken } = useAuth();
  const calleRef = useRef<HTMLInputElement>(null);
  const [mirando, setMirando] = useState(false);
  const [confirmada, setConfirmada] = useState("");
  const [problema, setProblema] = useState("");
  const [autocompleteOn, setAutocompleteOn] = useState(false);

  // Autocompletado en la calle. Igual que en la tienda: elegir una sugerencia
  // rellena ciudad y código postal, que es donde más se equivoca quien copia
  // una dirección de un mensaje.
  useEffect(() => {
    if (!mapsEnabled() || !calleRef.current) return;
    let ac: google.maps.places.Autocomplete | null = null;
    let cancelado = false;
    void ensureMaps().then((g) => {
      if (!g || cancelado || !calleRef.current) return;
      ac = new g.maps.places.Autocomplete(calleRef.current, {
        fields: ["address_components", "formatted_address"],
        types: ["address"],
        componentRestrictions: { country: ["us"] },
      });
      setAutocompleteOn(true);
      ac.addListener("place_changed", () => {
        if (cancelado) return;
        const comps = ac!.getPlace().address_components ?? [];
        if (!comps.length) return;
        const numero = pick(comps, "street_number")?.long_name ?? "";
        const calle = pick(comps, "route")?.long_name ?? "";
        const ciudad =
          pick(comps, "locality")?.long_name ??
          pick(comps, "sublocality_level_1")?.long_name ??
          pick(comps, "sublocality")?.long_name ??
          pick(comps, "postal_town")?.long_name ??
          "";
        const zip = pick(comps, "postal_code")?.long_name ?? "";
        setAddr((a) => ({
          ...a,
          line1: [numero, calle].filter(Boolean).join(" ") || a.line1,
          city: ciudad,
          zip,
        }));
      });
    }).catch(() => { if (!cancelado) setAutocompleteOn(false); });
    return () => {
      cancelado = true;
      if (ac) google.maps.event.clearInstanceListeners(ac);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El veredicto, con espera: se pregunta cuando deja de escribir, no en cada
  // tecla. Cada llamada le cuesta dinero a la tienda.
  const completa = addr.line1.trim() !== "" && addr.city.trim() !== "" && addr.zip.trim() !== "";
  useEffect(() => {
    if (!completa) {
      setMirando(false);
      setConfirmada("");
      setProblema("");
      return;
    }
    let cancelado = false;
    setMirando(true);
    const espera = setTimeout(async () => {
      try {
        const token = await getToken();
        if (!token || cancelado) return;
        const res = await fetch("/api/direccion", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ line1: addr.line1, city: addr.city, zip: addr.zip }),
        });
        const d = (await res.json().catch(() => null)) as
          | { comprobada?: boolean; precision?: string; problema?: string; formateada?: string; areaIssue?: DeliveryAreaIssue | null }
          | null;
        if (cancelado) return;
        // Apagada o sin respuesta: no se dice nada. Un aviso que aparece porque
        // falta una llave de Google enseña a ignorar los avisos.
        if (!res.ok || !d || d.comprobada !== true) {
          setConfirmada("");
          setProblema("");
          return;
        }
        if (d.areaIssue) {
          setConfirmada("");
          setProblema(deliveryAreaMessage(d.areaIssue));
        } else if (d.precision === "exacta") {
          setConfirmada(d.formateada || "");
          setProblema("");
        } else {
          setConfirmada("");
          setProblema(d.problema || "Google no pudo confirmar esa dirección.");
        }
      } catch {
        if (!cancelado) { setConfirmada(""); setProblema(""); }
      } finally {
        if (!cancelado) setMirando(false);
      }
    }, 800);
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addr.line1, addr.city, addr.zip, completa]);

  return (
    <>
      <input
        ref={calleRef}
        className="field nac-admin-address-input"
        type="text"
        name="delivery-street-address"
        aria-label="Calle y número"
        value={addr.line1}
        onChange={(e) => setAddr((a) => ({ ...a, line1: e.target.value }))}
        placeholder="Calle y número *"
        autoComplete="section-order-delivery shipping address-line1"
      />
      <p style={{ fontSize: 11.5, color: "var(--text-faint)", margin: "5px 0 8px", lineHeight: 1.45 }}>
        {autocompleteOn
          ? "Escribe la calle y el número y elige una sugerencia. También puedes completar la dirección manualmente."
          : "Completa calle, ciudad y ZIP. Comprobaremos la dirección al guardar."}
      </p>
      <input
        className="field"
        name="delivery-address-line2"
        aria-label="Depto / piso"
        autoComplete="section-order-delivery shipping address-line2"
        value={addr.line2}
        onChange={(e) => setAddr((a) => ({ ...a, line2: e.target.value }))}
        placeholder="Depto / piso (opcional)"
      />
      <div style={{ display: "flex", gap: 8 }}>
        <input className="field" name="delivery-city" aria-label="Ciudad" autoComplete="section-order-delivery shipping address-level2" value={addr.city} onChange={(e) => setAddr((a) => ({ ...a, city: e.target.value }))} placeholder="Ciudad *" style={{ flex: 2 }} />
        <input className="field" name="delivery-postal-code" aria-label="ZIP" autoComplete="section-order-delivery shipping postal-code" value={addr.zip} onChange={(e) => setAddr((a) => ({ ...a, zip: e.target.value }))} placeholder="ZIP *" style={{ flex: 1 }} inputMode="numeric" />
      </div>

      {completa && (mirando || confirmada || problema) && (
        <div style={{ fontSize: 12, lineHeight: 1.45, marginTop: -2 }}>
          {mirando ? (
            <span style={{ color: "var(--text-faint)" }}>
              <IconLabel name="search" size={12}>Comprobando con Google…</IconLabel>
            </span>
          ) : confirmada ? (
            // En columna y no un bloque suelto dentro de un <span>: IconLabel es
            // `inline-flex`, y meterle un hermano `display:block` dentro de un
            // elemento en línea parte la caja de formas que dependen del
            // navegador. Aquí lo que se quiere es una columna, así que se pide
            // una columna.
            <div style={{ display: "flex", flexDirection: "column", gap: 1, color: "#2e7d32", fontWeight: 600 }}>
              <IconLabel name="check" size={12}>Confirmada</IconLabel>
              <span style={{ fontWeight: 400, color: "var(--text-faint)" }}>{confirmada}</span>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 1, color: "var(--terracotta)", fontWeight: 600 }}>
              <IconLabel name="alert" size={12}>{problema}</IconLabel>
              <span style={{ fontWeight: 400, color: "var(--text-faint)" }}>
                Revisa calle, ciudad y ZIP. Al guardar comprobaremos que la dirección está dentro del estado de Nueva York.
              </span>
            </div>
          )}
        </div>
      )}

      <input
        className="field"
        name="delivery-instructions"
        aria-label="Indicaciones de entrega"
        autoComplete="off"
        value={addr.instructions}
        onChange={(e) => setAddr((a) => ({ ...a, instructions: e.target.value }))}
        placeholder="Indicaciones (opcional)"
      />
    </>
  );
}

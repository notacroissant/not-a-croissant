"use client";

import { useEffect, useRef, useState } from "react";
import { ensureMaps, mapsEnabled } from "@/lib/maps";
import { useAuth } from "@/context/AuthContext";
import { IconLabel } from "@/components/ui/Icon";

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
 * LA DIRECCIÓN DE UN PEDIDO MANUAL, COMPROBADA CON GOOGLE.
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
 * 2. **El veredicto de Google, antes de guardar.** Y es un AVISO, no un
 *    candado: aquí no se bloquea nada. Ella carga direcciones que Google no
 *    tiene —un edificio sin número, un local por su nombre, la entrada por el
 *    patio— y en eso sabe más que el mapa. Bloquearla sería decirle que se
 *    equivoca cuando lo normal es que tenga razón. En la tienda sí se bloquea,
 *    porque ahí escribe un desconocido y nadie lo va a revisar después.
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
      ac.addListener("place_changed", () => {
        const comps = ac!.getPlace().address_components ?? [];
        const numero = pick(comps, "street_number")?.long_name ?? "";
        const calle = pick(comps, "route")?.long_name ?? "";
        const ciudad =
          pick(comps, "locality")?.long_name ??
          pick(comps, "sublocality")?.long_name ??
          pick(comps, "postal_town")?.long_name ??
          "";
        const zip = pick(comps, "postal_code")?.long_name ?? "";
        setAddr((a) => ({
          ...a,
          line1: [numero, calle].filter(Boolean).join(" ") || a.line1,
          city: ciudad || a.city,
          zip: zip || a.zip,
        }));
      });
    });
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
          | { comprobada?: boolean; precision?: string; problema?: string; formateada?: string }
          | null;
        if (cancelado) return;
        // Apagada o sin respuesta: no se dice nada. Un aviso que aparece porque
        // falta una llave de Google enseña a ignorar los avisos.
        if (!d || d.comprobada !== true) {
          setConfirmada("");
          setProblema("");
          return;
        }
        if (d.precision === "exacta") {
          setConfirmada(d.formateada || "");
          setProblema("");
        } else {
          setConfirmada("");
          setProblema(d.problema || "Google no pudo confirmar esa dirección.");
        }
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
        className="field"
        value={addr.line1}
        onChange={(e) => setAddr((a) => ({ ...a, line1: e.target.value }))}
        placeholder="Calle y número *"
        autoComplete="off"
      />
      <input
        className="field"
        value={addr.line2}
        onChange={(e) => setAddr((a) => ({ ...a, line2: e.target.value }))}
        placeholder="Depto / piso (opcional)"
      />
      <div style={{ display: "flex", gap: 8 }}>
        <input className="field" value={addr.city} onChange={(e) => setAddr((a) => ({ ...a, city: e.target.value }))} placeholder="Ciudad *" style={{ flex: 2 }} />
        <input className="field" value={addr.zip} onChange={(e) => setAddr((a) => ({ ...a, zip: e.target.value }))} placeholder="ZIP *" style={{ flex: 1 }} inputMode="numeric" />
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
              {/* Que quede claro que puede seguir: si no, un aviso en rojo
                  junto a un botón de guardar parece un candado. */}
              <span style={{ fontWeight: 400, color: "var(--text-faint)" }}>
                Puedes guardarlo igual — el repartidor se queda sin punto en el mapa, nada más.
              </span>
            </div>
          )}
        </div>
      )}

      <input
        className="field"
        value={addr.instructions}
        onChange={(e) => setAddr((a) => ({ ...a, instructions: e.target.value }))}
        placeholder="Indicaciones (opcional)"
      />
    </>
  );
}

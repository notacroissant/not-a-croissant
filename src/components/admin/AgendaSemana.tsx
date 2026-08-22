"use client";

import { useMemo, useState } from "react";
import Icon, { IconLabel } from "@/components/ui/Icon";
import HelpTip from "@/components/ui/HelpTip";
import SectionLabel from "@/components/ui/SectionLabel";
import { agenda, masDias, type DiaDeAgenda, type PedidoDelDia } from "@/lib/agenda";
import { fmtQty } from "@/lib/format";

/**
 * La agenda: qué hay comprometido cada día y qué días no se hornea.
 *
 * Es la pantalla que evita el error más caro del obrador: aceptar más de lo que
 * cabe en el horno. Antes el tope existía —un número en Ajustes— pero no había
 * forma de VER cómo iba cada día, así que el número no servía para decidir
 * nada; te enterabas de que el jueves estaba lleno cuando un cliente se
 * llevaba el rechazo.
 *
 * Y cerrar un día suelto no se podía en absoluto. La tienda entera sí, pero
 * "el jueves me voy" obligaba a cerrarlo todo o a no cerrar nada.
 *
 * Tocar un día lo cierra o lo reabre. Cerrar no borra los pedidos que ya
 * tuviera: sólo impide que entren nuevos, porque a los que ya te compraron hay
 * que llamarlos, no dejarlos sin avisar.
 */

const DIAS_VISTA = 14;

const COLOR: Record<DiaDeAgenda["estado"], { fondo: string; texto: string; nombre: string }> = {
  cerrado: { fondo: "rgb(var(--ink-rgb) / .1)", texto: "var(--text-faint)", nombre: "Cerrado" },
  lleno: { fondo: "rgb(var(--accent-rgb) / .18)", texto: "var(--terracotta)", nombre: "Lleno" },
  "queda-poco": { fondo: "rgb(var(--accent-rgb) / .08)", texto: "var(--terracotta)", nombre: "Queda poco" },
  libre: { fondo: "transparent", texto: "rgb(var(--ink-rgb) / .75)", nombre: "" },
};

function nombreDelDia(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  // Mediodía UTC: a medianoche, cualquier huso al oeste de Greenwich —Nueva
  // York lo está— enseñaría el día anterior.
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-AR", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export default function AgendaSemana({
  orders,
  blockedDates,
  maxDozensPerDay,
  onBlockedChange,
}: {
  orders: PedidoDelDia[];
  blockedDates: string[];
  maxDozensPerDay: number;
  /** Guarda la lista nueva. Devuelve el error para enseñar, o null. */
  onBlockedChange: (fechas: string[]) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const hoy = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const dias = useMemo(
    () => agenda(hoy, DIAS_VISTA, { blockedDates, maxDozensPerDay }, orders),
    [hoy, blockedDates, maxDozensPerDay, orders]
  );

  async function alternar(fecha: string) {
    setError("");
    setBusy(fecha);
    const cerrado = blockedDates.includes(fecha);
    const nuevas = cerrado ? blockedDates.filter((f) => f !== fecha) : [...blockedDates, fecha];
    try {
      const err = await onBlockedChange(nuevas.sort());
      if (err) setError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <SectionLabel>
        <IconLabel name="calendar" size={13}>Los próximos días</IconLabel>
        <HelpTip text="Cuánto tienes comprometido cada día y qué días no horneas. Toca un día para cerrarlo o volver a abrirlo: cerrado, la web deja de tomar pedidos para ese día. Los pedidos que ya tuviera NO se borran — a ésos hay que llamarlos." />
      </SectionLabel>

      {maxDozensPerDay === 0 && (
        <div style={{ fontSize: 12, color: "var(--text-faint)", lineHeight: 1.45 }}>
          Sin tope de docenas por día. Ponlo en Ajustes del negocio y aquí verás cuánto queda libre en cada uno.
        </div>
      )}

      {error && (
        <div style={{ fontSize: 12.5, color: "var(--terracotta)", fontWeight: 600 }}>
          <IconLabel name="alert" size={13}>{error}</IconLabel>
        </div>
      )}

      <div className="tap-rows" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {dias.map((d) => {
          const c = COLOR[d.estado];
          const cerrado = d.estado === "cerrado";
          return (
            <button
              key={d.fecha}
              type="button"
              onClick={() => alternar(d.fecha)}
              disabled={busy === d.fecha}
              aria-label={`${nombreDelDia(d.fecha)}: ${cerrado ? "cerrado, tocar para abrir" : "abierto, tocar para cerrar"}`}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                width: "100%",
                minHeight: 44,
                padding: "8px 12px",
                borderRadius: 12,
                border: "1px solid rgb(var(--ink-rgb) / .12)",
                background: c.fondo,
                cursor: "pointer",
                textAlign: "left",
                opacity: busy === d.fecha ? 0.5 : 1,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                <Icon name={cerrado ? "moon" : "store"} size={14} />
                <span
                  style={{
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: cerrado ? "var(--text-faint)" : "var(--ink)",
                    textDecoration: cerrado ? "line-through" : "none",
                  }}
                >
                  {nombreDelDia(d.fecha)}
                </span>
              </span>

              <span style={{ display: "inline-flex", alignItems: "baseline", gap: 8, flex: "none" }}>
                {d.usadas > 0 && (
                  <span style={{ fontSize: 12.5, color: "rgb(var(--ink-rgb) / .7)" }}>
                    {fmtQty(d.usadas)}
                    {d.tope > 0 ? ` / ${d.tope}` : ""} doc.
                  </span>
                )}
                {c.nombre && (
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: c.texto }}>{c.nombre}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div style={{ fontSize: 11.5, color: "var(--text-faint)", lineHeight: 1.45 }}>
        Hasta el {nombreDelDia(masDias(hoy, DIAS_VISTA - 1))}.
      </div>
    </div>
  );
}

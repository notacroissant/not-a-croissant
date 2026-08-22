"use client";

import { useState } from "react";
import AgendaSemana from "./AgendaSemana";
import { useConfigTienda } from "./useConfigTienda";
import type { Order } from "@/lib/types";

/**
 * La tienda y la semana, en Hoy.
 *
 * Estaban las dos dentro de Catálogo, a tres toques (Más → Catálogo → bajar).
 * Y no son configuración: "hoy no tomo más pedidos" y "el jueves no horneo" se
 * deciden sobre la marcha, muchas veces con el obrador lleno. Lo que se decide
 * sobre la marcha va en la pantalla con la que se arranca el día.
 */
export default function LaSemana({
  orders,
  onSave,
}: {
  orders: Order[];
  onSave: (patch: Record<string, unknown>) => Promise<boolean>;
}) {
  const { cfg, abierta, cerrados } = useConfigTienda();
  const [guardando, setGuardando] = useState(false);

  async function alternarTienda() {
    // Cerrar la tienda entera se pregunta; abrirla no. Cerrarla apaga las
    // ventas hasta que alguien se acuerde de volver, y ese "alguien se acuerde"
    // es justo lo que falla.
    if (abierta && !confirm("¿Cerrar la tienda? Nadie va a poder hacer pedidos hasta que la vuelvas a abrir.")) return;
    setGuardando(true);
    try {
      await onSave({ preordersOpen: !abierta });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <>
      <div className="card" style={{ padding: "14px 16px", flex: "none", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Tienda</div>
          <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
            {abierta ? "Abierta · reciben pedidos" : "Cerrada · no reciben pedidos"}
          </div>
        </div>
        <button
          onClick={() => void alternarTienda()}
          className="btn"
          disabled={guardando}
          style={{
            background: abierta ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .12)",
            color: abierta ? "#fff" : "var(--text-faint)",
            padding: "0 16px",
            minHeight: 40,
            fontSize: 12.5,
            fontWeight: 700,
            opacity: guardando ? 0.5 : 1,
          }}
        >
          {abierta ? "Abierta" : "Cerrada"}
        </button>
      </div>

      <div className="card" style={{ padding: "14px 16px", flex: "none" }}>
        <AgendaSemana
          orders={orders}
          blockedDates={cerrados}
          maxDozensPerDay={cfg.maxDozensPerDay}
          onBlockedChange={async (fechas) => ((await onSave({ blockedDates: fechas })) ? null : "No se pudo guardar. Prueba de nuevo.")}
        />
      </div>
    </>
  );
}

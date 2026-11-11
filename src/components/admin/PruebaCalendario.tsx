"use client";

import { useState } from "react";
import { IconLabel } from "@/components/ui/Icon";

export interface VeredictoUI {
  ok: boolean;
  titulo: string;
  detalle: string;
  queHacer: string;
  fecha?: string;
  /** Con quién y dónde lo intentó, para poder compararlo con Google. */
  cuenta?: string;
  calendario?: string;
}

/**
 * ¿Está bien enganchado el calendario?
 *
 * Antes no había forma de saberlo sin hacer un pedido con entrega y mirar. Si
 * no aparecía, tampoco había forma de saber POR QUÉ: los avisos del servidor
 * van a los registros de Vercel, que nadie abre.
 *
 * Esto escribe un evento de verdad —no pregunta si el calendario existe, que es
 * lo que un calendario compartido en modo lectura contestaría que sí— y lo deja
 * puesto. Un "funciona" que hay que creerse vale mucho menos que un evento que
 * se ve en el calendario del teléfono.
 */
export default function PruebaCalendario({
  probar,
  quitar,
}: {
  probar: (fecha: string) => Promise<VeredictoUI | null>;
  quitar: () => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [quitando, setQuitando] = useState(false);
  const [v, setV] = useState<VeredictoUI | null>(null);
  const [quitado, setQuitado] = useState(false);
  const [error, setError] = useState("");

  async function correr() {
    setBusy(true);
    setError("");
    setQuitado(false);
    // La fecha del TELÉFONO, no la del servidor: el servidor vive en UTC y de
    // noche en Nueva York ya está en el día siguiente. El evento tiene que
    // caer donde ella lo va a buscar.
    const hoy = new Date();
    const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
    const r = await probar(fecha);
    setBusy(false);
    if (!r) {
      setError("No se pudo hacer la prueba. Recarga la página y vuelve a intentarlo.");
      return;
    }
    setV(r);
  }

  async function quitarla() {
    setQuitando(true);
    setError("");
    const err = await quitar();
    setQuitando(false);
    if (err) setError(err);
    else {
      setQuitado(true);
      setV(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <div style={{ fontSize: 14.5, fontWeight: 700 }}>Calendario de delivery y pickup</div>
        <div style={{ fontSize: 12.5, lineHeight: 1.45, color: "var(--text-faint)", marginTop: 2 }}>
          Los pedidos con fecha se escriben solos en tu Google Calendar: 🚚 DELIVERY en azul y
          🛍️ PICKUP en verde. El nombre indica el tipo aunque tu calendario no muestre los colores.
          Esta prueba comprueba la conexión sin crear un pedido.
        </div>
      </div>

      <button
        type="button"
        onClick={() => void correr()}
        disabled={busy}
        className="btn"
        style={{
          alignSelf: "flex-start",
          minHeight: 44,
          padding: "0 18px",
          borderRadius: 999,
          border: "1.5px solid var(--terracotta)",
          background: "transparent",
          color: "var(--terracotta)",
          fontSize: 13.5,
          fontWeight: 700,
          cursor: busy ? "wait" : "pointer",
          opacity: busy ? 0.6 : 1,
        }}
      >
        <IconLabel name="calendar" size={14}>{busy ? "Probando…" : "Probar el calendario"}</IconLabel>
      </button>

      {v && (
        <div
          style={{
            borderRadius: 12,
            padding: "11px 13px",
            background: v.ok ? "var(--cream-alt)" : "rgb(var(--accent-rgb) / .1)",
            border: v.ok ? "1px solid rgb(var(--ink-rgb) / .12)" : "1px solid rgb(var(--accent-rgb) / .3)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div style={{ fontSize: 13.5, fontWeight: 700, color: v.ok ? "var(--ink)" : "var(--terracotta)" }}>
            <IconLabel name={v.ok ? "check" : "alert"} size={13}>{v.titulo}</IconLabel>
          </div>
          <div style={{ fontSize: 12.5, lineHeight: 1.5, color: "var(--text-faint)" }}>{v.detalle}</div>
          {/* Qué hacer, separado de lo que pasó: es lo que se lee de verdad
              cuando algo no funciona. */}
          {v.queHacer && (
            <div style={{ fontSize: 12.5, lineHeight: 1.5, fontWeight: 600 }}>{v.queHacer}</div>
          )}
          {/* Con quién y dónde. Va SIEMPRE, no sólo cuando falla: cuando
              funciona sirve para saber en cuál de los calendarios mirar. */}
          {(v.cuenta || v.calendario) && (
            <div style={{ fontSize: 11.5, lineHeight: 1.6, color: "var(--text-faint)", borderTop: "1px solid rgb(var(--ink-rgb) / .12)", paddingTop: 7, marginTop: 1 }}>
              <div style={{ fontWeight: 700, marginBottom: 2 }}>Lo intentó con esto — compáralo con lo que ves en Google:</div>
              {v.cuenta && (
                <div style={{ wordBreak: "break-all" }}>
                  Cuenta: <b style={{ color: "var(--ink)" }}>{v.cuenta}</b>
                </div>
              )}
              {v.calendario && (
                <div style={{ wordBreak: "break-all" }}>
                  Calendario: <b style={{ color: "var(--ink)" }}>{v.calendario}</b>
                </div>
              )}
            </div>
          )}

          {v.ok && (
            <button
              type="button"
              onClick={() => void quitarla()}
              disabled={quitando}
              style={{
                alignSelf: "flex-start",
                display: "inline-flex",
                alignItems: "center",
                minHeight: 40,
                background: "none",
                border: 0,
                padding: "0 4px 0 0",
                fontSize: 12.5,
                fontWeight: 700,
                color: "var(--terracotta)",
                cursor: quitando ? "wait" : "pointer",
              }}
            >
              <IconLabel name="x" size={13}>{quitando ? "Quitando…" : "Quitar el evento de prueba"}</IconLabel>
            </button>
          )}
        </div>
      )}

      {quitado && (
        <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-faint)" }}>
          <IconLabel name="check" size={12}>Quitado del calendario.</IconLabel>
        </div>
      )}

      {error && (
        <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--terracotta)" }}>
          <IconLabel name="alert" size={12}>{error}</IconLabel>
        </div>
      )}
    </div>
  );
}


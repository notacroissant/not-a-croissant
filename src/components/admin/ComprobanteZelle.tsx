"use client";

import { useState } from "react";
import { IconLabel } from "@/components/ui/Icon";
import { useZelleProofAdmin } from "./useZelleProofAdmin";
import { fraseDeVeredicto, type VeredictoComprobante } from "@/lib/comprobante";
import { fmtCents } from "@/lib/format";
import type { Order } from "@/lib/types";

/**
 * El comprobante de un Zelle: verlo, adjuntarlo, cambiarlo o quitarlo.
 *
 * Vive aparte porque hace falta en dos sitios y por la misma razón en los dos:
 * la captura llega cuando llega. Estaba en la pestaña Pagos, que es donde se
 * verifican los Zelle — pero quien busca un pedido lo abre TOCÁNDOLO, y en ese
 * pop-up no había ningún campo. Un control que sólo existe donde el
 * programador supuso que se iba a buscar es un control que no existe.
 */
export default function ComprobanteZelle({
  order,
  compacto = false,
}: {
  order: Order;
  /** En el pop-up de editar, sin la miniatura grande: ahí el espacio es del pedido. */
  compacto?: boolean;
}) {
  const { adjuntar, quitar } = useZelleProofAdmin();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Se mira el método GUARDADO y no el que se esté eligiendo: el servidor
  // rechaza un comprobante en un pedido que no es de Zelle, así que ofrecerlo
  // antes de guardar el cambio sería ofrecer un botón que va a fallar.
  if (order.paymentMethod !== "zelle") return null;

  async function conArchivo(f: File | null) {
    if (!f) return;
    setError("");
    setBusy(true);
    try {
      await adjuntar(order.id, f);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function quitarlo() {
    if (!confirm(`¿Quitar el comprobante del pedido ${order.orderNum}?`)) return;
    setError("");
    setBusy(true);
    try {
      await quitar(order.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Lo que dijo la lectura de la captura. "sin-revisar" no se enseña: no
  // aporta nada y llenaría de ruido los pedidos de siempre.
  const veredicto: VeredictoComprobante | null = !order.zelleProofUrl
    ? null
    : order.zelleProofCheck === "coincide" && typeof order.zelleProofAmountCents === "number"
      ? { estado: "coincide", leidoCents: order.zelleProofAmountCents }
      : order.zelleProofCheck === "no-coincide" && typeof order.zelleProofAmountCents === "number"
        ? { estado: "no-coincide", leidoCents: order.zelleProofAmountCents, esperadoCents: order.totalCents }
        : order.zelleProofCheck === "ilegible"
          ? { estado: "ilegible" }
          : null;
  const alarma = veredicto?.estado === "no-coincide";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
      {/* Lo que dice la captura, al lado de lo que hay que cobrar. Es un AVISO:
          no marca nada como pagado ni impide cobrarlo. */}
      {veredicto && (
        <div
          style={{
            fontSize: 12.5,
            lineHeight: 1.45,
            fontWeight: alarma ? 700 : 600,
            color: alarma ? "var(--terracotta)" : "var(--text-faint)",
            background: alarma ? "rgb(var(--accent-rgb) / .1)" : "transparent",
            border: alarma ? "1px solid rgb(var(--accent-rgb) / .3)" : "0",
            borderRadius: alarma ? 10 : 0,
            padding: alarma ? "8px 10px" : 0,
          }}
        >
          <IconLabel name={alarma ? "alert" : veredicto.estado === "coincide" ? "check" : "search"} size={13}>
            {fraseDeVeredicto(veredicto, fmtCents)}
          </IconLabel>
        </div>
      )}
      {order.zelleProofUrl && !compacto && (
        <a href={order.zelleProofUrl} target="_blank" rel="noreferrer" style={{ display: "block" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={order.zelleProofUrl}
            alt="Comprobante Zelle"
            style={{ width: "100%", maxHeight: 220, objectFit: "cover", borderRadius: 12, border: "1px solid rgb(var(--ink-rgb) / .15)" }}
          />
          <div style={{ fontSize: 11, color: "var(--terracotta)", marginTop: 4, fontWeight: 700 }}>Ver comprobante en grande →</div>
        </a>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            minHeight: 40,
            padding: "0 13px",
            borderRadius: 999,
            border: "1px solid rgb(var(--ink-rgb) / .25)",
            fontSize: 12.5,
            fontWeight: 700,
            color: "rgb(var(--ink-rgb) / .75)",
            cursor: busy ? "wait" : "pointer",
            opacity: busy ? 0.5 : 1,
          }}
        >
          <input type="file" accept="image/*" style={{ display: "none" }} disabled={busy} onChange={(e) => void conArchivo(e.target.files?.[0] ?? null)} />
          <IconLabel name="paperclip" size={14}>
            {busy ? "Subiendo…" : order.zelleProofUrl ? "Cambiar comprobante" : "Adjuntar comprobante"}
          </IconLabel>
        </label>

        {/* En el pop-up no hay miniatura, así que el enlace es la única forma
            de comprobar QUÉ hay adjunto antes de cambiarlo o quitarlo. */}
        {order.zelleProofUrl && compacto && (
          <a href={order.zelleProofUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 700, color: "var(--terracotta)", textDecoration: "none", padding: "10px 0" }}>
            Ver el que hay →
          </a>
        )}

        {order.zelleProofUrl && !busy && (
          <button
            type="button"
            onClick={() => void quitarlo()}
            style={{ background: "none", border: 0, padding: "10px 0", fontSize: 12, color: "var(--text-faint)", cursor: "pointer" }}
          >
            Quitar
          </button>
        )}
      </div>

      {error && (
        <div style={{ fontSize: 12, color: "var(--terracotta)", fontWeight: 600 }}>
          <IconLabel name="alert" size={12}>{error}</IconLabel>
        </div>
      )}
    </div>
  );
}

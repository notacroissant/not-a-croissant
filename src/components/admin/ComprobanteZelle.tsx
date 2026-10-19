"use client";

import { useState } from "react";
import { IconLabel } from "@/components/ui/Icon";
import { useZelleProofAdmin } from "./useZelleProofAdmin";
import { useAuth } from "@/context/AuthContext";
import { cotejar, fraseDeVeredicto, type VeredictoComprobante } from "@/lib/comprobante";
import { propinaDe } from "@/lib/ingresos";
import { fmtCents } from "@/lib/format";
import { ZELLE_WARNING } from "@/lib/zelleReview";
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
  const { adjuntar, quitar, revisar } = useZelleProofAdmin();
  const { getToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [propinando, setPropinando] = useState(false);
  const [revisando, setRevisando] = useState(false);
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

  /**
   * Anotar lo que pagó de más como propina.
   *
   * Corrección manual de lo que calculó la lectura automática. También permite
   * registrar una diferencia que el lector dejó pendiente de revisión.
   */
  async function anotarPropina(cents: number) {
    setError("");
    setPropinando(true);
    try {
      const token = await getToken();
      if (!token) throw new Error("Sesión expirada, inicia sesión de nuevo.");
      const res = await fetch("/api/admin/orders/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: order.id, tipCents: cents }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error || "No se pudo anotar la propina.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPropinando(false);
    }
  }

  async function revisarlo() {
    setError("");
    setRevisando(true);
    try {
      const motivo = await revisar(order.id);
      if (motivo) setError(motivo);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRevisando(false);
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

  /**
   * Lo que dijo la lectura de la captura.
   *
   * El veredicto se vuelve a CALCULAR a partir del monto leído y del total de
   * ahora, en vez de leer la etiqueta que se guardó. Así no pueden decir cosas
   * distintas: si el pedido cambió de total después de la lectura, la etiqueta
   * guardada se habría quedado vieja y el aviso mentiría.
   *
   * Y "sin revisar" SÍ se enseña, aunque al principio decidí callarlo. Callado,
   * un comprobante sin leer se veía exactamente igual que uno leído y correcto:
   * la misma pantalla en blanco para "todo bien" y para "no se miró nada". Eso
   * es lo que hay que decir en voz alta, no lo que hay que ahorrarse.
   */
  const veredicto: VeredictoComprobante | null = !order.zelleProofUrl
    ? null
    : order.zelleProofCheck === "ilegible"
      ? { estado: "ilegible" }
      : typeof order.zelleProofAmountCents === "number"
        ? cotejar(order.zelleProofAmountCents, order.prepaidPlan?.paidTotalCents ?? order.totalCents)
        : { estado: "sin-revisar" };
  // Sólo pagar de MENOS es una alarma. De más no hay nada que arreglar.
  const outdatedReview = !!order.zelleProofUrl && order.zelleProofReviewVersion !== 2;
  const alarma = veredicto?.estado === "no-coincide" || !!order.prepaidPlan && veredicto?.estado === "de-mas" || !!order.zelleProofWarnings?.length || outdatedReview;
  const deMas = veredicto?.estado === "de-mas";
  // Lo que sobra de este pago y lo que ya se anotó como propina. Si son
  // iguales, ese dinero ya está contado y no hay nada que ofrecer.
  const sobran = veredicto?.estado === "de-mas" ? veredicto.sobranCents : 0;
  const propina = propinaDe(order);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
      <div className="zelle-bank-notice">
        {order.prepaidPlan && <p>Este comprobante corresponde al paquete completo: {fmtCents(order.prepaidPlan.paidTotalCents)} para {order.prepaidPlan.deliveryCount} entregas. A este pedido se asignaron {fmtCents(order.prepaidPlan.allocatedCents)}.</p>}
        <strong>{order.paymentStatus === "paid" ? "Pago confirmado por el equipo" : "Pendiente de confirmar en el banco"}</strong>
        <p>La captura permite comparar el importe; no demuestra que el dinero haya llegado. Comprueba remitente, importe y fecha en tu banco.</p>
      </div>
      {!!order.zelleProofWarnings?.length && <div className="zelle-review-alert" role="note"><strong>Revisar comprobante</strong>{order.zelleProofWarnings.map(w => <p key={w}>{ZELLE_WARNING[w]}</p>)}</div>}
      {outdatedReview && <div className="zelle-review-alert" role="note"><strong>Comprobación incompleta</strong><p>La lectura anterior no comprobó todos los datos. Pulsa «Revisar el comprobante» para comprobar código del pedido, destinatario, fecha y transferencia. No des por válida la propina automática anterior.</p></div>}
      <p style={{ fontSize: 12, margin: 0, color: "var(--text-faint)" }}>Comparar el importe no valida el comprobante. Si hay advertencias, la diferencia queda pendiente de revisión. El pago solo se confirma al comprobar el ingreso en el banco.</p>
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
          <IconLabel name={alarma ? "alert" : veredicto.estado === "coincide" ? "check" : deMas ? "sparkle" : "search"} size={13}>
            {order.prepaidPlan ? fraseDeVeredicto(veredicto, fmtCents).replace(/el pedido/g, `el paquete de ${order.prepaidPlan.deliveryCount} entregas`) : fraseDeVeredicto(veredicto, fmtCents)}
          </IconLabel>
          {/* Sólo cuando no hay lectura: si ya se leyó un monto, volver a leer
              la misma imagen daría lo mismo y el botón sería un adorno. */}
          {(outdatedReview || order.zelleProofWarnings?.length || veredicto.estado === "sin-revisar" || veredicto.estado === "ilegible") && (
            <button
              type="button"
              onClick={() => void revisarlo()}
              disabled={revisando}
              style={{
                display: "inline-flex",
                alignItems: "center",
                minHeight: 40,
                marginTop: 2,
                background: "none",
                border: 0,
                padding: "0 4px 0 0",
                fontSize: 12.5,
                fontWeight: 700,
                color: "var(--terracotta)",
                cursor: revisando ? "wait" : "pointer",
                opacity: revisando ? 0.5 : 1,
              }}
            >
              <IconLabel name="search" size={13}>{revisando ? "Leyendo…" : "Revisar el comprobante"}</IconLabel>
            </button>
          )}
        </div>
      )}
      {order.zelleProofTipReview && <p role="status" style={{ fontSize: 12, margin: 0 }}>{order.prepaidPlan ? "El importe no coincide con el pago del paquete. Revisa la diferencia; no se registra como propina." : "La diferencia necesita revisión antes de anotarla como propina."}</p>}
      {/* Lo que sobró, a un toque de quedar contado. Sin este botón el aviso de
          "pagó de más" sería sólo una curiosidad: el dinero seguiría sin
          aparecer en ninguna cuenta. */}
      {!order.prepaidPlan && sobran > 0 && propina !== sobran && (
        <button
          type="button"
          onClick={() => void anotarPropina(sobran)}
          disabled={propinando}
          style={{
            alignSelf: "flex-start",
            minHeight: 40,
            padding: "0 14px",
            borderRadius: 999,
            border: "1.5px solid var(--terracotta)",
            background: "transparent",
            color: "var(--terracotta)",
            fontSize: 12.5,
            fontWeight: 700,
            cursor: propinando ? "wait" : "pointer",
            opacity: propinando ? 0.5 : 1,
          }}
        >
          <IconLabel name="sparkle" size={13}>
            {propinando ? "Anotando…" : `Anotar ${fmtCents(sobran)} como propina`}
          </IconLabel>
        </button>
      )}

      {/* Anotada y con vuelta atrás: si al final no era propina, se quita sin
          tener que tocar el pedido. */}
      {propina > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, color: "var(--terracotta)" }}>
          <IconLabel name="sparkle" size={13}>{order.tipSource === "zelle-receipt" ? (outdatedReview || order.zelleProofWarnings?.length ? "Propina automática pendiente de revisión" : "Propina automática") : "Propina anotada"}: {fmtCents(propina)}</IconLabel>
          <button
            type="button"
            onClick={() => void anotarPropina(0)}
            disabled={propinando}
            style={{ display: "inline-flex", alignItems: "center", minHeight: 40, background: "none", border: 0, padding: "0 4px", fontSize: 12, fontWeight: 400, color: "var(--text-faint)", cursor: "pointer" }}
          >
            No era propina
          </button>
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
          <a href={order.zelleProofUrl} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", minHeight: 40, fontSize: 12, fontWeight: 700, color: "var(--terracotta)", textDecoration: "none" }}>
            Ver el que hay →
          </a>
        )}

        {order.zelleProofUrl && !busy && (
          <button
            type="button"
            onClick={() => void quitarlo()}
            style={{ display: "inline-flex", alignItems: "center", minHeight: 40, background: "none", border: 0, padding: "0 4px", fontSize: 12, color: "var(--text-faint)", cursor: "pointer" }}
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

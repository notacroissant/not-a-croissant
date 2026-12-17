"use client";
import EmailHistory from "./EmailHistory";
import PaymentDateField from "./PaymentDateField";

import { useId, useMemo, useRef, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import QtyStepper from "@/components/ui/QtyStepper";
import { IconLabel } from "@/components/ui/Icon";
import SectionLabel from "@/components/ui/SectionLabel";
import HelpTip from "@/components/ui/HelpTip";
import { useOrderCatalog, wholesaleLabel } from "./useOrderCatalog";
import { useStoreConfig } from "@/components/useStoreConfig";
import { customerSteps, smallestStep, snapQtyAdmin, wholesaleView } from "@/lib/catalog";
import { fmtCents, fmtQty } from "@/lib/format";
import { envioSeEscribe } from "@/lib/envio";
import ComprobanteZelle from "./ComprobanteZelle";
import DireccionAdmin from "./DireccionAdmin";
import DeliveryAreaException from "./DeliveryAreaException";
import {
  netPaidCents,
  missingDiscountReason,
  paymentOutcome,
  recalcOrder,
  MAX_REASON_LEN,
  type EditDiscount,
} from "@/lib/orderEdit";
import { cobradoPorStripe } from "@/lib/orderPayment";
import type { Fulfillment, Order, Product } from "@/lib/types";

/**
 * Editar un pedido ya creado: productos, cantidades y descuento.
 *
 * El cliente llama y quiere media docena más, o quiere quitar algo, o hay que
 * hacerle un descuento porque se retrasó la horneada. Antes de esto la única
 * salida era cancelar el pedido entero y rehacerlo, lo que además le mandaba al
 * cliente un correo de cancelación por algo que nadie canceló.
 *
 * El resumen del dinero queda junto a Guardar. Si una reducción requiere
 * devolver dinero, se procesa primero desde Reembolsar y luego se guarda la
 * edición. Así todas las devoluciones usan la misma operación coordinada.
 *
 * La cuenta la hace `recalcOrder`, la MISMA función que usa el servidor. Así lo
 * que se lee aquí antes de guardar es lo que se va a guardar — y no una segunda
 * versión de la aritmética que algún día se desincroniza de la primera.
 */

const MUTED = "var(--text-faint)";

export default function EditarPedido({
  order,
  open,
  onClose,
  onSave,
  onPayment,
  onStatus,
  embedded = false,
  hideManagement = false,
}: {
  order: Order;
  open: boolean;
  embedded?: boolean;
  hideManagement?: boolean;
  onClose: () => void;
  /** Devuelve null si salió bien, o el mensaje de error para enseñar. */
  onSave: (payload: Record<string, unknown>) => Promise<string | null>;
  /** Corregir a mano si está pagado y por qué medio. Devuelve el error, o null. */
  onPayment: (payload: Record<string, unknown>) => Promise<string | null>;
  /** Fijar el estado del pedido, también hacia atrás. */
  onStatus: (status: number) => Promise<string | null>;
}) {
  const { catalog, notice } = useOrderCatalog(open && !!order.wholesale);
  const store = useStoreConfig();

  // El catálogo de esta pantalla: lo que está a la venta MÁS lo que este pedido
  // ya lleva. Un producto que se dio de baja después de venderse tiene que
  // seguir viéndose aquí, o editar el pedido lo borraría sin avisar.
  const products = useMemo<Product[]>(() => {
    const enPedido = new Set(order.items.map((i) => i.productId));
    const vivos = catalog.filter((p) => p.active !== false || enPedido.has(p.id));
    // Ya vienen con la lista que le toca a este pedido, así que el precio que
    // se LEE en cada fila es el mismo con el que se cobra. Traerlos a precio de
    // mostrador y cobrar el mayorista por debajo sería enseñar una cifra y
    // guardar otra.
    return order.wholesale ? vivos.map(wholesaleView) : vivos;
  }, [catalog, order.items, order.wholesale]);

  const inicial = useMemo(() => {
    const q: Record<string, number> = {};
    for (const it of order.items.filter(i => !i.promotionGift)) q[it.productId] = (q[it.productId] ?? 0) + it.qty;
    return q;
  }, [order.items]);

  const [qty, setQty] = useState<Record<string, number>>(inicial);
  const [modo, setModo] = useState<"percent" | "fixed">("fixed");
  const [valor, setValor] = useState(
    order.discountCents ? (order.discountCents / 100).toFixed(2) : ""
  );
  const [motivo, setMotivo] = useState(order.discountReason ?? "");
  const motivoHelpId = useId();
  const [busy, setBusy] = useState(false);
  const saveLock = useRef(false);
  const [error, setError] = useState("");

  // ── Retiro o domicilio ───────────────────────────────────────────────
  //
  // Cambiarlo cambia el TOTAL, porque aparece o desaparece el envío, así que
  // vive aquí dentro y no en un botón suelto: el resumen del dinero de abajo
  // tiene que enseñar lo que va a pasar ANTES de guardar.
  const entregaOriginal: "pickup" | "delivery" = order.fulfillment === "delivery" ? "delivery" : "pickup";
  const [entrega, setEntrega] = useState<"pickup" | "delivery">(entregaOriginal);
  const [deliveryAreaException, setDeliveryAreaException] = useState(false);
  const [dir, setDir] = useState({
    line1: order.address?.line1 ?? "",
    line2: order.address?.line2 ?? "",
    city: order.address?.city ?? "New York",
    zip: order.address?.zip ?? "",
    instructions: order.address?.instructions ?? "",
  });
  // A un mayorista el envío se le escribe: depende de dónde esté.
  const envioAMano = envioSeEscribe({ fulfillment: entrega, wholesale: order.wholesale });
  const [envio, setEnvio] = useState(
    order.deliveryFeeCents ? String(order.deliveryFeeCents / 100) : ""
  );
  const envioEscritoCents = Math.max(0, Math.round((Number(envio.replace(",", ".")) || 0) * 100));
  const cambiaEntrega = entrega !== entregaOriginal;
  const cambiaDireccion = entrega === "delivery" && (Object.keys(dir) as (keyof typeof dir)[])
    .some(key => dir[key].trim() !== (order.address?.[key] ?? ""));
  const cambioDeEntrega = cambiaEntrega
    ? {
        fulfillment: entrega,
        deliveryFeeCents: envioAMano ? envioEscritoCents : store.deliveryFeeCents,
      }
    : undefined;
  const faltaDireccion = entrega === "delivery" && (!dir.line1.trim() || !dir.city.trim() || !dir.zip.trim());
  // Un pedido de retiro no pasa por "En camino": ese paso no existe en su
  // recorrido. El servidor lo rechaza igual; aquí se dice antes de intentarlo.
  const yaSalio = cambiaEntrega && entrega === "pickup" && order.status === 3;

  const numero = Number(valor.replace(",", "."));
  const discount: EditDiscount = {
    mode: modo,
    value: Number.isFinite(numero) && numero > 0 ? (modo === "percent" ? numero : Math.round(numero * 100)) : 0,
    reason: motivo,
  };

  const catalogById = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products]);
  const lines = useMemo(
    () => products.filter((p) => (qty[p.id] || 0) > 0).map((p) => ({ productId: p.id, qty: qty[p.id] })),
    [products, qty]
  );

  // La misma función que corre en el servidor.
  const next = recalcOrder(order, catalogById, lines, discount, store.cardFeePct, cambioDeEntrega);
  const outcome = paymentOutcome(order, next.totalCents);

  const cambio = next.totalCents !== order.totalCents;
  const hayCambios =
    cambio ||
    cambiaEntrega ||
    cambiaDireccion ||
    Object.keys(next.stockDelta).length > 0 ||
    next.discountCents !== (order.discountCents ?? 0) ||
    (next.discountReason || "") !== (order.discountReason ?? "");
  const vacio = next.items.length === 0;
  const faltaMotivo = missingDiscountReason(order, next);

  async function guardar() {
    if (saveLock.current || notice) return;
    setError("");
    if (outcome.kind === "refund") {
      setError(`Primero devuelve ${fmtCents(outcome.cents)} desde Reembolsar en el pedido. Después podrás guardar este cambio.`);
      return;
    }
    if (vacio) {
      setError("Un pedido no puede quedarse sin productos. Si ya no va, ciérralo y usa Cancelar.");
      return;
    }
    if (faltaDireccion) {
      setError("Para llevarlo a domicilio hacen falta calle, ciudad y código postal.");
      return;
    }
    if (yaSalio) {
      setError("Este pedido ya salió a reparto. Cámbialo de estado antes de pasarlo a retiro.");
      return;
    }
    if (faltaMotivo) {
      setError("Escribe el motivo del descuento para guardar los cambios.");
      return;
    }
    saveLock.current = true;
    setBusy(true);
    try {
      const err = await onSave({
        orderId: order.id,
        items: lines,
        ...(order.wholesale ? { expectedItemsCents: next.itemsCents } : {}),
        discount,
        ...(entrega === "delivery" && (cambiaDireccion || cambiaEntrega) ? { deliveryAreaException } : {}),
        ...(cambiaDireccion && !cambiaEntrega ? { address: dir } : {}),
        ...(cambiaEntrega
          ? {
              fulfillment: entrega,
              address: entrega === "delivery" ? dir : null,
              ...(envioAMano ? { deliveryFeeCents: envioEscritoCents } : {}),
            }
          : {}),
      });
      if (err) setError(err);
      else onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No se pudo confirmar el guardado. Tus cambios siguen aquí; revisa el pedido antes de reintentar.");
    } finally {
      saveLock.current = false;
      setBusy(false);
    }
  }

  const Frame = embedded ? InlineEditor : Sheet;
  if (notice) return <Frame open={open} onClose={onClose} title={`Editar ${order.orderNum}`}
    subtitle="Precios mayoristas" footer={<button className="btn" onClick={onClose}>Cerrar</button>}>{notice}</Frame>;
  return (
    <Frame
      open={open}
      onClose={onClose}
      title={`Editar ${order.orderNum}`}
      subtitle={`${order.customerName} · ${order.paymentStatus === "paid" ? "pagado" : order.paymentStatus === "refunded" ? "reembolsado" : "sin pagar"}${order.wholesale ? " · precios mayoristas" : ""}`}
      footer={
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <ResumenDinero order={order} totalDespues={next.totalCents} outcome={outcome} />
          {error && (
            <div style={{ fontSize: 12.5, lineHeight: 1.45, color: "var(--terracotta)", fontWeight: 600 }}>
              <IconLabel name="alert" size={13}>{error}</IconLabel>
            </div>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="btn"
              style={{ flex: 1, padding: 12, fontSize: 13, background: "#fff", border: "1px solid var(--line-strong)", color: "rgb(var(--ink-rgb) / .7)", fontWeight: 700 }}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={guardar}
              className="btn btn-primary"
              disabled={busy || !hayCambios || vacio || faltaMotivo || outcome.kind === "refund"}
              style={{ flex: 2, padding: 12, fontSize: 13, opacity: busy || !hayCambios || vacio || faltaMotivo || outcome.kind === "refund" ? 0.5 : 1 }}
            >
              {busy ? "Guardando…" : hayCambios ? "Guardar los cambios" : "Sin cambios"}
            </button>
          </div>
        </div>
      }
    >
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <SectionLabel>Productos</SectionLabel>
      <div style={{ display: "flex", flexDirection: "column", gap: 9, marginBottom: 16 }}>
        {products.map((p) => {
          const q = qty[p.id] || 0;
          const antes = inicial[p.id] || 0;
          return (
            <div key={p.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <div style={{ fontSize: 13.5, flex: 1, minWidth: 0 }}>
                {p.emoji} {p.nameEs}
                <span style={{ color: "var(--text-faint)", fontSize: 12 }}> · {order.wholesale ? wholesaleLabel(p) : fmtCents(p.priceCents)}</span>
                {/* En línea y no debajo: partido en dos renglones, el escalón de
                    al lado deja de estar a la altura del nombre y la fila se ve
                    torcida justo en la que acabas de tocar. */}
                {q !== antes && (
                  <span style={{ color: "var(--terracotta)", fontSize: 11.5, fontWeight: 700 }}>
                    {" "}· antes {fmtQty(antes)}
                  </span>
                )}
              </div>
              {/* El mismo contador del mostrador: los botones para ajustar de
                  a poco, y el número escribible para cargar treinta de una. */}
              <QtyStepper
                qty={q}
                onChange={(n) => { setQty((prev) => ({ ...prev, [p.id]: n })); setError(""); }}
                step={smallestStep(p)}
                snap={(n) => snapQtyAdmin(p, n)}
                stepDown={(cur, st) => snapQtyAdmin(p, Math.max(0, cur - st))}
                name={p.nameEs}
              />
            </div>
          );
        })}
      </div>

      {/* El estado y el pago: se corrigen aquí, donde ya se está mirando el
          pedido, en vez de en otra pantalla. Guardan solos al tocar, porque
          son de una decisión —"esto ya salió", "esto lo pagó en efectivo"— y
          no de las que se piensan junto al resto. */}
      {!hideManagement && <EstadoYPago order={order} onPayment={onPayment} onStatus={onStatus} />}
      {!hideManagement && <EmailHistory key={order.id} orderId={order.id} />}

      {/* Retiro o domicilio. Va antes del descuento porque mueve el total por
          su cuenta: el envío aparece o desaparece, y eso hay que verlo en el
          resumen del dinero antes de guardar. */}
      <SectionLabel>Entrega</SectionLabel>
      <div style={{ display: "flex", gap: 8 }}>
        {(["pickup", "delivery"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setEntrega(f)}
            className="btn"
            style={{
              flex: 1,
              padding: 11,
              fontSize: 12.5,
              fontWeight: 700,
              background: entrega === f ? "var(--ink)" : "#fff",
              color: entrega === f ? "var(--cream)" : "rgb(var(--ink-rgb) / .7)",
              border: "1px solid var(--line-strong)",
            }}
            aria-pressed={entrega === f}
          >
            <IconLabel name={f === "pickup" ? "pin" : "truck"} size={14}>
              {f === "pickup" ? "Retiro" : "Domicilio"}
            </IconLabel>
          </button>
        ))}
      </div>

      {entrega === "delivery" && (
        <>
          <DireccionAdmin addr={dir} setAddr={setDir} />
          {(cambiaDireccion || cambiaEntrega) && <DeliveryAreaException checked={deliveryAreaException} onChange={setDeliveryAreaException} />}
          {envioAMano && cambiaEntrega && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-faint)", flex: "none" }}>Envío $</span>
              <input
                className="field"
                type="text"
                inputMode="decimal"
                value={envio}
                onChange={(e) => setEnvio(e.target.value)}
                placeholder="0.00"
                style={{ flex: 1 }}
                aria-label="Costo del envío para este mayorista"
              />
              <HelpTip align="right" text="El envío de un mayorista depende de dónde esté, así que lo pones tú. Déjalo en 0 si no le cobras el viaje." />
            </div>
          )}
        </>
      )}

      {cambiaEntrega && (
        <div style={{ fontSize: 12.5, lineHeight: 1.45, color: "var(--terracotta)", fontWeight: 600 }}>
          <IconLabel name="alert" size={13}>
            {entrega === "delivery"
              ? `Pasa a domicilio: se le suma el envío de ${fmtCents(next.deliveryFeeCents)}.`
              : "Pasa a retiro: se le quita el envío y se borra la dirección."}
          </IconLabel>
        </div>
      )}

      <SectionLabel>Descuento</SectionLabel>
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        {(["fixed", "percent"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setModo(m)}
            className="btn"
            style={{
              flex: 1,
              padding: 9,
              fontSize: 12.5,
              fontWeight: 700,
              background: modo === m ? "var(--ink)" : "#fff",
              color: modo === m ? "var(--cream)" : "rgb(var(--ink-rgb) / .7)",
              border: "1px solid var(--line-strong)",
            }}
          >
            {m === "fixed" ? "En dólares" : "En porcentaje"}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: MUTED, width: 16, textAlign: "center" }}>
          {modo === "fixed" ? "$" : "%"}
        </span>
        <input
          className="field"
          value={valor}
          onChange={(e) => { setValor(e.target.value); setError(""); }}
          inputMode="decimal"
          placeholder={modo === "fixed" ? "5.00" : "10"}
          style={{ flex: 1 }}
          aria-label={modo === "fixed" ? "Descuento en dólares" : "Descuento en porcentaje"}
        />
        <span style={{ fontSize: 13, fontWeight: 700, color: next.discountCents ? "var(--terracotta)" : MUTED, minWidth: 62, textAlign: "right" }}>
          −{fmtCents(next.discountCents)}
        </span>
      </div>
      <input
        className="field"
        value={motivo}
        onChange={(e) => { setMotivo(e.target.value.slice(0, MAX_REASON_LEN)); setError(""); }}
        placeholder="Motivo del descuento (ej. se retrasó la horneada)"
        style={{ width: "100%" }}
        aria-label="Motivo del descuento"
        aria-invalid={faltaMotivo || undefined}
        aria-describedby={motivoHelpId}
      />
      <div id={motivoHelpId} role={faltaMotivo ? "alert" : undefined} style={{ fontSize: 11.5, color: faltaMotivo ? "var(--terracotta)" : MUTED, marginTop: 5, lineHeight: 1.45 }}>
        {faltaMotivo
          ? "Escribe el motivo del descuento para guardar los cambios."
          : "Indica el motivo si añades o cambias el descuento. Puedes conservar el descuento actual sin escribir un motivo nuevo."}
      </div>

      <div style={{ marginTop: 16, borderTop: "1px solid rgb(var(--ink-rgb) / .1)", paddingTop: 12, fontSize: 12.5, color: MUTED, display: "flex", flexDirection: "column", gap: 4 }}>
        <Fila label="Productos" value={fmtCents(next.itemsCents)} />
        {next.discountCents > 0 && <Fila label="Descuento" value={`−${fmtCents(next.discountCents)}`} />}
        {next.deliveryFeeCents > 0 && <Fila label={cambiaEntrega ? "Envío" : "Envío (no cambia)"} value={fmtCents(next.deliveryFeeCents)} />}
        {next.cardFeeCents > 0 && <Fila label="Recargo tarjeta (ya cobrado)" value={fmtCents(next.cardFeeCents)} />}
      </div>
      </fieldset>
    </Frame>
  );
}


/**
 * Dónde va el pedido y cómo se pagó, corregibles a mano.
 *
 * Dos filas de botones y nada más. Se guarda al tocar, sin un "guardar" aparte,
 * porque cada uno es una decisión suelta: "esto ya salió a reparto", "esto lo
 * pagó en efectivo". Meterlos en el mismo guardado que los productos obligaría
 * a confirmar dos cosas que no tienen nada que ver.
 *
 * Lo que NO está aquí, a propósito: «reembolsado». Marcarlo no devuelve un
 * centavo, y quien lo tocara creería que el cliente ya tiene su dinero. Eso se
 * hace desde el botón de reembolsar, en «Gestionar», que sí lo mueve.
 */
export function EstadoYPago({
  order,
  onPayment,
  onStatus,
  mode = "all",
  hideProof = false,
  hideZelleConfirmation = false,
}: {
  order: Order;
  mode?: "all" | "status" | "payment";
  hideProof?: boolean;
  hideZelleConfirmation?: boolean;
  onPayment: (payload: Record<string, unknown>) => Promise<string | null>;
  onStatus: (status: number) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const pasos = customerSteps(order.fulfillment as Fulfillment);
  const porStripe = cobradoPorStripe(order);
  const reembolsado = order.paymentStatus === "refunded";

  async function fijarEstado(n: number) {
    if (n === order.status) return;
    setBusy(`s${n}`); setError(""); setAviso("");
    try {
      const err = await onStatus(n);
      if (err) setError(err);
      else if (n < order.status) setAviso("Listo. Al retroceder no se le avisa al cliente.");
    } finally { setBusy(""); }
  }

  async function fijarPago(patch: Record<string, unknown>) {
    setBusy(JSON.stringify(patch)); setError(""); setAviso("");
    try {
      const err = await onPayment({ orderId: order.id, ...patch });
      if (err) setError(err);
    } finally { setBusy(""); }
  }

  const chip = (activo: boolean, disabled: boolean, onClick: () => void, key: string, hijo: React.ReactNode) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      disabled={disabled || busy !== ""}
      style={{
        padding: "8px 12px",
        borderRadius: 999,
        fontSize: 12.5,
        fontWeight: 700,
        cursor: disabled ? "default" : "pointer",
        border: `1px solid ${activo ? "var(--terracotta)" : "var(--line-strong)"}`,
        background: activo ? "var(--terracotta)" : "#fff",
        color: activo ? "var(--cream)" : disabled ? "var(--text-faint)" : "var(--ink)",
        opacity: disabled && !activo ? 0.5 : 1,
      }}
    >
      {hijo}
    </button>
  );

  return (
    <div style={{ marginBottom: 16 }}>
      {mode !== "payment" && <>
      <SectionLabel>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          Estado del pedido
          <HelpTip align="left" text="Toca dónde va de verdad. Se puede volver atrás para corregir un toque de más — y al retroceder NO se le avisa al cliente, para no mandarle dos veces el mismo aviso." />
        </span>
      </SectionLabel>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
        {pasos.map((p) => chip(order.status === p.status, false, () => void fijarEstado(p.status), `s${p.status}`, busy === `s${p.status}` ? "…" : p.label))}
      </div>

      </>}
      {mode !== "status" && <>
      <SectionLabel>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          Pago
          <HelpTip align="left" text="Arriba, si ya te pagó. Abajo, por qué medio. Se guardan al tocar. «Reembolsado» no está aquí a propósito: marcarlo no devolvería el dinero — eso se hace desde “Reembolsar, arriba en la ficha”." />
        </span>
      </SectionLabel>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
        {(reembolsado
          ? ([["refunded", "Reembolsado"]] as const)
          : ([["pending", "Sin pagar"], ["paid", "Pagado"], ["failed", "Cobro fallido"]] as const)
        ).filter(([v]) => !(hideZelleConfirmation && order.paymentMethod === "zelle" && v === "paid" && order.paymentStatus !== "paid")).map(([v, l]) =>
          chip(order.paymentStatus === v, reembolsado, () => void fijarPago({ paymentStatus: v }), v, busy.includes(v) ? "…" : v === "paid" && order.paymentMethod === "zelle" ? "Confirmado en el banco" : l)
        )}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {(["cash", "zelle", "card", "other"] as const).map((v) =>
          chip(
            order.paymentMethod === v,
            porStripe || reembolsado,
            () => void fijarPago({ paymentMethod: v }),
            v,
            busy.includes(v) ? "…" : PAGO_ES[v]
          )
        )}
      </div>

      <PaymentDateField key={`${order.id}:${order.paidAt ?? 0}`} order={order} save={onPayment} />

      {/* El comprobante del Zelle, pegado al método de pago que es de lo que
          habla. Aquí es donde se busca: quien quiere ver o cambiar algo de un
          pedido lo TOCA, y hasta ahora este pop-up no tenía ningún campo. */}
      {!hideProof && order.paymentMethod === "zelle" && (
        <div style={{ marginTop: 10 }}>
          <SectionLabel>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              Comprobante
              <HelpTip align="left" text="La captura de la transferencia. Adjúntala aquí si te la mandaron por WhatsApp o Instagram: así deja de vivir en un chat. Se puede cambiar y quitar." />
            </span>
          </SectionLabel>
          <ComprobanteZelle order={order} compacto />
        </div>
      )}

      {porStripe && (
        <div style={{ marginTop: 7, fontSize: 11.5, lineHeight: 1.45, color: MUTED }}>
          El método no se puede cambiar: este pedido lo cobró Stripe de verdad, y decir que fue
          otra cosa sólo rompería la cuenta de comisiones.
        </div>
      )}
      {reembolsado && (
        <div style={{ marginTop: 7, fontSize: 11.5, lineHeight: 1.45, color: MUTED }}>
          Reembolsado: el pago ya se cerró y no se toca desde aquí.
        </div>
      )}
      </>}
      {aviso && (
        <div style={{ marginTop: 7, fontSize: 12, lineHeight: 1.45, color: MUTED, fontWeight: 600 }}>
          <IconLabel name="check" size={12}>{aviso}</IconLabel>
        </div>
      )}
      {error && (
        <div style={{ marginTop: 7, fontSize: 12, lineHeight: 1.45, color: "var(--terracotta)", fontWeight: 600 }}>
          <IconLabel name="alert" size={12}>{error}</IconLabel>
        </div>
      )}
    </div>
  );
}

const PAGO_ES: Record<string, string> = { cash: "Efectivo", zelle: "Zelle", card: "Tarjeta", other: "Otro" };

function Fila({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
      <span>{label}</span>
      <span style={{ fontWeight: 600 }}>{value}</span>
    </div>
  );
}

/**
 * Lo que va a pasar con el dinero, en una frase y en grande.
 *
 * Va pegado al botón de Guardar y no arriba del todo por un motivo concreto:
 * es lo último que se lee antes de tocar, y es lo único de esta pantalla que
 * no se puede deshacer solo.
 */
function ResumenDinero({
  order,
  totalDespues,
  outcome,
}: {
  order: Order;
  totalDespues: number;
  outcome: ReturnType<typeof paymentOutcome>;
}) {
  const sube = totalDespues > order.totalCents;
  // Cada estado de pago dice lo suyo.
  //
  // Un pedido REEMBOLSADO caía en el último caso y decía "Sin pagar todavía:
  // pagará $65" — o sea, la cabecera decía "reembolsado" y el pie decía que el
  // cliente todavía debe pagar. Las dos cosas no pueden ser ciertas, y la que
  // se lee justo encima del botón de guardar es la que se cree.
  const frase =
    outcome.kind === "refund"
      ? `Primero devuelve ${fmtCents(outcome.cents)} desde Reembolsar en el pedido. Después podrás guardar este cambio.`
      : outcome.kind === "due"
        ? `Quedan ${fmtCents(outcome.cents)} pendientes. Puedes guardar y cobrarlos después.`
        : order.paymentStatus === "paid"
          ? "El nuevo total coincide con lo que queda pagado. Guardar no mueve dinero."
          : order.paymentStatus === "refunded"
            ? "Este pedido está reembolsado — editarlo no mueve dinero"
            : order.paymentStatus === "failed"
              ? `El cobro falló. Si vuelve a pagar, serán ${fmtCents(totalDespues)}`
              : `Sin pagar todavía: pagará ${fmtCents(totalDespues)}`;

  return (
    <div
      style={{
        background: "var(--cream-alt)",
        borderRadius: 12,
        padding: "10px 12px",
        border: outcome.kind === "none" ? "1px solid rgb(var(--ink-rgb) / .1)" : "1px solid rgb(var(--accent-rgb) / .35)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, fontSize: 13 }}>
        <span style={{ color: MUTED }}>
          {fmtCents(order.totalCents)} <span aria-hidden>→</span>{" "}
          <b style={{ color: "var(--ink)", fontSize: 15 }}>{fmtCents(totalDespues)}</b>
        </span>
        {order.paymentStatus === "paid" && netPaidCents(order) !== order.totalCents && (
          <span style={{ fontSize: 11.5, color: MUTED }}>pagó {fmtCents(netPaidCents(order))}</span>
        )}
      </div>
      <div
        style={{
          marginTop: 5,
          fontSize: 13,
          fontWeight: 700,
          lineHeight: 1.4,
          color: outcome.kind === "none" ? MUTED : "var(--terracotta)",
        }}
      >
        <IconLabel name={outcome.kind === "refund" ? "undo" : outcome.kind === "due" ? "alert" : sube ? "plus" : "check"} size={14}>
          {frase}
        </IconLabel>
      </div>
    </div>
  );
}


function InlineEditor({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode; open?: boolean; onClose?: () => void; title?: React.ReactNode; subtitle?: React.ReactNode }) {
  return <div>{children}<div style={{ marginTop: 18, borderTop: "1px solid var(--line)", paddingTop: 14 }}>{footer}</div></div>;
}


"use client";
import { useEffect, useState } from "react";
import type { Order, Fulfillment } from "@/lib/types";
import type { OrderActions } from "./orderWorkspaceTypes";
import { effectiveTimeSlot, timeSlotLabel, type TimeSlot } from "@/lib/serviceSchedule";
import { STATUS_LABELS } from "@/lib/catalog";
import { describeItems, fmtCents, formatOrderDate, formatAddress, mapsUrl } from "@/lib/format";
import { invoiceBlocker } from "@/lib/invoice";
import { zelleOrderConfirmed } from "@/lib/zelleConfirmation";
import { waLink } from "@/lib/whatsapp";
import { telHref } from "@/lib/phone";
import Icon, { IconLabel } from "@/components/ui/Icon";
import HelpTip from "@/components/ui/HelpTip";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import EditarPedido, { EstadoYPago } from "./EditarPedido";
import PanelOrderWorkflow from "./OrderWorkflow";
import { ZelleVerifyCard } from "./PendingPayments";
import EmailHistory from "./EmailHistory";
import WorkTabs from "./WorkTabs";
const PAY_LABEL: Record<string, string> = { apple: "Apple Pay", google: "Google Pay", card: "Tarjeta", zelle: "Zelle", cash: "Efectivo", other: "Otro" };
// Chip background/text per status 0..4.
const CHIP_BG = ["var(--cream-alt)", "var(--terracotta)", "var(--ink)", "var(--gold)", "rgb(var(--ink-rgb) / .08)"];
const CHIP_C = ["var(--terracotta)", "var(--cream)", "var(--cream)", "var(--maroon)", "rgb(var(--ink-rgb) / .5)"];

/** WhatsApp + call buttons for an order's customer phone (nothing if no phone). */
function ContactButtons({ order: o }: { order: Order }) {
  if (!o.customerPhone) return null;
  const wa = waLink(o.customerPhone, `Hola ${o.customerName}, sobre tu pedido ${o.orderNum} 🥐`);
  return (
    <>
      {wa && (
        <a href={wa} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, background: "#25D366", color: "#fff", padding: "8px 10px", fontSize: 12, fontWeight: 700 }}>
          <IconLabel name="chat" size={14}>WhatsApp</IconLabel>
        </a>
      )}
      <a href={telHref(o.customerPhone) ?? "#"} className="btn" style={{ flex: 1, background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", padding: "8px 10px", fontSize: 12 }}>
        <IconLabel name="phone" size={14}>Llamar</IconLabel>
      </a>
    </>
  );
}

/** Shows the confirmed date (✅) if set, else the customer's preferred date (a coordinar). */
function DateLine({ order: o, mt }: { order: Order; mt: number }) {
  return <div style={{ marginTop: mt, fontSize: 12, color: "var(--maroon)" }}>
    <IconLabel name="calendar" size={13}>{o.confirmedDate ? `${o.confirmedDate} · confirmada` : o.pickupDate ? `${o.pickupDate} · a coordinar` : "Sin fecha"}</IconLabel>
    <div style={{ fontWeight: 700, marginTop: 3 }}>{timeSlotLabel(effectiveTimeSlot(o))}{o.deliveryException ? " · reparto excepcional" : ""}</div>
  </div>;
}

export default function OrderWorkspaceBody({ order: o, actions, onVerify, initialTab = "pedido" }: { initialTab?: "pedido" | "pago"; order: Order; actions: OrderActions; onVerify: (order: Order) => Promise<void> }) {
  const fulfillment = o.fulfillment as Fulfillment;
  const cancelled = !!o.cancelledAt;
  const [active, setActive] = useState<string>(initialTab);
  const [editorVersion, setEditorVersion] = useState(0);
  const [error, setError] = useState("");
  const [note, setNote] = useState(o.adminNote ?? "");
  const [noteSaved, setNoteSaved] = useState(false);
  const [actionBusy, setActionBusy] = useState<"note" | "cancel" | "refund" | "date" | "invoice" | null>(null);
  const [invoiceMsg, setInvoiceMsg] = useState("");
  const [dateVal, setDateVal] = useState(o.confirmedDate ?? o.pickupDate ?? "");
  const [dateSaved, setDateSaved] = useState(false);
  const [slotVal, setSlotVal] = useState<TimeSlot | null>(effectiveTimeSlot(o));
  useEffect(() => setSlotVal(effectiveTimeSlot(o)), [o.timeSlot, o.confirmedTimeSlot]);

  useEffect(() => setNote(o.adminNote ?? ""), [o.adminNote]);
  useEffect(() => setDateVal(o.confirmedDate ?? o.pickupDate ?? ""), [o.confirmedDate, o.pickupDate]);

  async function confirmDate() {
    if (!dateVal) return;
    setError("");
    setActionBusy("date");
    setDateSaved(false);
    try {
      if (await actions.confirmDate(o, dateVal, slotVal)) {
        setDateSaved(true);
        setTimeout(() => setDateSaved(false), 2000);
      } else setError("No se pudo confirmar la fecha. Revisa el pedido e inténtalo de nuevo.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      setActionBusy(null);
    }
  }

  async function saveNote() {
    setError("");
    setActionBusy("note");
    setNoteSaved(false);
    try {
      if (await actions.saveNote(o, note)) {
        setNoteSaved(true);
        setTimeout(() => setNoteSaved(false), 2000);
      } else setError("No se pudo guardar la nota. Inténtalo de nuevo.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      setActionBusy(null);
    }
  }

  async function doCancel() {
    const paid = o.paymentStatus === "paid";
    const msg = paid
      ? `¿Cancelar el pedido ${o.orderNum}? Como está pagado, se reembolsará ${fmtCents(o.totalCents)} (tarjeta: automático; Zelle: a coordinar). Se avisará al cliente.`
      : `¿Cancelar el pedido ${o.orderNum}? Se avisará al cliente.`;
    if (!confirm(msg)) return;
    setError("");
    setActionBusy("cancel");
    try {
      if (!await actions.cancel(o)) setError("No se pudo cancelar el pedido. Su estado no ha sido confirmado.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      setActionBusy(null);
    }
  }

  /**
   * La factura la manda STRIPE, no nosotros. Lo que hace este botón es
   * pedírsela: Stripe la crea con las líneas del pedido, se la manda por email
   * al cliente con los métodos de pago de la cuenta, y cuando la pagan el
   * pedido se marca pagado solo.
   */
  async function doInvoice() {
    const bloqueo = invoiceBlocker(o);
    if (bloqueo) {
      setInvoiceMsg(bloqueo);
      return;
    }
    if (!confirm(`¿Mandarle a ${o.customerEmail} la factura del pedido ${o.orderNum} por ${fmtCents(o.totalCents)}? La manda Stripe.`)) return;
    setError("");
    setActionBusy("invoice");
    setInvoiceMsg("");
    try {
      const err = await actions.invoice(o);
      setInvoiceMsg(err ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      setActionBusy(null);
    }
  }

  async function doRefund() {
    const alreadyRefunded = Math.max(0, Math.floor(Number(o.refundedCents) || 0));
    const remaining = Math.max(0, o.totalCents - alreadyRefunded);
    if (remaining <= 0) {
      alert("Este pedido ya fue reembolsado por completo.");
      return;
    }
    const input = prompt(
      `Monto a reembolsar del pedido ${o.orderNum} (máx ${fmtCents(remaining)}).\nDeja el valor para reembolsar todo, o pon un monto menor para parcial.`,
      (remaining / 100).toFixed(2)
    );
    if (input === null) return; // cancelled
    const dollars = Number(input.replace(",", "."));
    if (!Number.isFinite(dollars) || dollars <= 0) {
      alert("Monto inválido.");
      return;
    }
    const amountCents = Math.min(Math.round(dollars * 100), remaining);
    const isPartial = amountCents < remaining;
    if (!confirm(`¿Reembolsar ${fmtCents(amountCents)}${isPartial ? " (parcial)" : ""} del pedido ${o.orderNum}? Se avisará al cliente.`)) return;
    setError("");
    setActionBusy("refund");
    try {
      if (!await actions.refund(o, amountCents)) setError("No se pudo confirmar el reembolso. Revisa el estado antes de reintentar.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      setActionBusy(null);
    }
  }

  return <div>
    <div style={{ marginBottom: 14 }}>        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 700, fontSize: 14, textDecoration: cancelled ? "line-through" : "none" }}>
            {o.orderNum} · {o.customerName}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
            {/* Que se vea desde la lista: un total mayorista al lado de uno
                normal, sin decir cuál es cuál, parece un error de precio. */}
            {o.wholesale && (
              <div style={{ background: "rgb(var(--accent-rgb) / .12)", color: "var(--terracotta)", border: "1px solid rgb(var(--accent-rgb) / .35)", borderRadius: 999, padding: "3px 9px", fontSize: 9.5, fontWeight: 700, letterSpacing: ".06em" }}>
                MAYORISTA
              </div>
            )}
            {cancelled ? (
              <div style={{ background: "rgb(var(--ink-rgb) / .12)", color: "rgb(var(--ink-rgb) / .7)", borderRadius: 999, padding: "4px 12px", fontSize: 11, fontWeight: 700 }}>CANCELADO</div>
            ) : (
              <div style={{ background: CHIP_BG[o.status], color: CHIP_C[o.status], borderRadius: 999, padding: "4px 12px", fontSize: 11, fontWeight: 700, letterSpacing: ".04em" }}>
                {STATUS_LABELS[o.status].toUpperCase()}
              </div>
            )}
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: "rgb(var(--ink-rgb) / .65)", margin: "6px 0 10px", display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ minWidth: 0 }}>
            {zelleOrderConfirmed(o) && <div style={{ fontWeight: 700, marginBottom: 6 }}>Pedido confirmado automáticamente · banco por verificar</div>}
            {describeItems(o.items)} · <b>{fmtCents(o.totalCents)}</b> · {PAY_LABEL[o.paymentMethod] ?? o.paymentMethod}
            {o.paymentStatus === "paid" ? " ✓" : o.paymentStatus === "pending" ? " · pendiente" : o.paymentStatus === "refunded" ? " · reembolsado" : ""}
          </span>

        </div>
</div>
    {error && <p role="alert" style={{ color: "var(--terracotta)" }}>{error}</p>}
    <WorkTabs label="Gestionar pedido" activeKey={active} onSelect={setActive} disabled={!!actionBusy} items={[
      { key: "pedido", label: "Pedido y entrega", content: <>


      {/* Una factura mandada y sin pagar es dinero esperando: tiene que verse
          desde la lista, con el enlace a la de Stripe para poder reenviarla o
          enseñársela al cliente por teléfono sin entrar a Stripe. */}
      {/* Y si NO se ha mandado, también hay que verlo. Un pedido entregado y sin
          cobrar es dinero perdido justo por no acordarse; el hueco callado era
          exactamente la forma de que se pierda. */}
      {o.wholesale && !o.stripeInvoiceId && !cancelled && o.paymentStatus !== "paid" && o.paymentStatus !== "refunded" && (
        <div style={{ background: "var(--cream-alt)", border: "1px dashed rgb(var(--ink-rgb) / .25)", borderRadius: 10, padding: "7px 10px", marginBottom: 10, fontSize: 12, color: "var(--text-faint)", fontWeight: 700 }}>
          <IconLabel name="mail" size={13}>Factura sin enviar</IconLabel>
        </div>
      )}

      {o.stripeInvoiceSyncReview && <p role="status" style={{ fontSize: 12.5, color: "var(--terracotta)" }}>{o.stripeInvoiceSyncReview}</p>}
      {o.stripeInvoiceId && !cancelled && (
        <div style={{ background: "var(--cream-alt)", border: "1px solid rgb(var(--ink-rgb) / .12)", borderRadius: 10, padding: "7px 10px", marginBottom: 10, fontSize: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontWeight: 700, color: o.stripeInvoiceStatus === "paid" ? "rgb(var(--ink-rgb) / .6)" : "var(--terracotta)" }}>
            <IconLabel name="bookmark" size={13}>
              {o.stripeInvoiceStatus === "paid"
                ? "Factura pagada"
                : o.stripeInvoiceStatus === "void"
                  ? "Factura anulada"
                  : o.stripeInvoiceStatus === "uncollectible"
                    ? "Factura incobrable"
                    : o.stripeInvoiceStatus === "draft"
                      ? "Factura en preparación"
                      : `Factura pendiente de pago${o.stripeInvoiceSentAt ? ` · enviada el ${formatOrderDate(o.stripeInvoiceSentAt)}` : ""}`}
            </IconLabel>
          </span>
          {o.stripeInvoiceUrl && (
            <a href={o.stripeInvoiceUrl} target="_blank" rel="noreferrer" style={{ flex: "none", fontSize: 12, fontWeight: 700, color: "var(--terracotta)" }}>
              Verla →
            </a>
          )}
        </div>
      )}

      {/* La diferencia por cobrar tiene que verse desde la lista: es dinero que
          está fuera de la aplicación esperando a que alguien lo cobre. */}
      {(o.balanceDueCents ?? 0) > 0 && !cancelled && (
        <div style={{ background: "rgb(var(--accent-rgb) / .1)", border: "1px solid rgb(var(--accent-rgb) / .35)", borderRadius: 10, padding: "7px 10px", marginBottom: 10, fontSize: 12, fontWeight: 700, color: "var(--terracotta)" }}>
          <IconLabel name="alert" size={13}>Por cobrar {fmtCents(o.balanceDueCents ?? 0)}</IconLabel>
        </div>
      )}

      {/* Fulfillment detail */}
      {fulfillment === "delivery" && o.address ? (
        <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "10px 12px", marginBottom: 12, fontSize: 12.5 }}>
          <div style={{ fontWeight: 700 }}><IconLabel name="truck" size={14}>Delivery</IconLabel></div>
          <div style={{ color: "rgb(var(--ink-rgb) / .75)", marginTop: 2 }}>{formatAddress(o.address)}</div>
          {o.address.instructions && (
            <div style={{ color: "var(--text-faint)", fontStyle: "italic", marginTop: 2 }}>“{o.address.instructions}”</div>
          )}
          <DateLine order={o} mt={4} />
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <a href={mapsUrl(o.address)} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, background: "var(--ink)", color: "var(--cream)", padding: "8px 10px", fontSize: 12 }}>
              <IconLabel name="map" size={13}>Mapa</IconLabel>
            </a>
            <ContactButtons order={o} />
          </div>
        </div>
      ) : (
        <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "10px 12px", marginBottom: 12, fontSize: 12.5 }}>
          <div style={{ fontWeight: 700 }}><IconLabel name="pin" size={14}>Pickup</IconLabel></div>
          <DateLine order={o} mt={2} />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <ContactButtons order={o} />
          </div>
        </div>
      )}


        {o.notes && <p><strong>Nota del cliente:</strong> {o.notes}</p>}
        {!cancelled && <PanelOrderWorkflow order={o} />}
          {!cancelled && o.status > 0 && <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Fecha y franja {o.confirmedDate ? <Icon name="check" size={13} stroke={2.4} /> : "· a coordinar"} <HelpTip align="left" text="Pon la fecha final acordada. Al confirmarla se le avisa al cliente y, en los pedidos de delivery, se habilita el pago (hasta ese momento el delivery queda reservado sin pagar)." /></span>
            </div>
            <input type="date" aria-label="Fecha acordada" className="field" value={dateVal} onChange={(e) => setDateVal(e.target.value)} style={{ width: "100%" }} />
            <div style={{ marginTop: 10 }}><TimeSlotPicker value={slotVal} onChange={setSlotVal} confirmed /></div>
            {fulfillment === "delivery" && <p style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 6 }}>Una fecha fuera del calendario habitual se acuerda como excepción solo para este pedido.</p>}
            {o.pickupDate && !o.confirmedDate && (
              <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 4 }}>Preferida del cliente: {o.pickupDate}</div>
            )}
            <button onClick={confirmDate} className="btn btn-terracotta" disabled={actionBusy === "date" || !dateVal} style={{ marginTop: 8, padding: "11px 14px", fontSize: 12 }}>
              {actionBusy === "date" ? "..." : dateSaved ? "✓ Guardado" : o.confirmedDate ? "Actualizar fecha y franja" : "Confirmar fecha y franja"}
            </button>
          </div>}

        {!cancelled && <details><summary>Corregir estado manualmente</summary><EstadoYPago mode="status" order={o} onPayment={actions.payment} onStatus={status => actions.setStatus(o, status)} /></details>}
      </> },
      { key: "pago", label: "Pago", content: <>
        {!cancelled && <EstadoYPago mode="payment" hideZelleConfirmation hideProof={o.paymentMethod === "zelle" && o.paymentStatus === "pending"} order={o} onPayment={actions.payment} onStatus={status => actions.setStatus(o, status)} />}
        {!cancelled && o.paymentMethod === "zelle" && o.paymentStatus === "pending" && <ZelleVerifyCard order={o} onVerify={() => onVerify(o)} />}
          {/* Cobrar por Stripe. La app no cobra: le pide a Stripe que mande su
              factura, con su correo, su página de pago y sus recordatorios. */}
          {o.wholesale && o.paymentStatus !== "paid" && o.paymentStatus !== "refunded" && !cancelled && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  Cobrar por Stripe
                  <HelpTip align="left" text="Stripe le manda al cliente su factura por email, con los métodos de pago que tengas configurados en tu cuenta. Reutiliza el cliente que ya tienes en Stripe. Cuando la pague, este pedido se marca pagado solo." />
                </span>
              </div>
              <button
                onClick={doInvoice}
                className="btn"
                disabled={actionBusy === "invoice" || !!invoiceBlocker(o)}
                style={{ width: "100%", padding: 10, fontSize: 12.5, fontWeight: 700, background: "#fff", border: "1px solid var(--terracotta)", color: "var(--terracotta)", opacity: invoiceBlocker(o) ? 0.5 : 1 }}
              >
                {actionBusy === "invoice" ? (
                  "Pidiéndosela a Stripe…"
                ) : (
                  <IconLabel name="mail" size={14}>
                    {o.stripeInvoiceId ? "Volver a facturar" : `Enviar factura por ${fmtCents(o.totalCents)}`}
                  </IconLabel>
                )}
              </button>
              {(invoiceMsg || invoiceBlocker(o)) && (
                <div style={{ marginTop: 6, fontSize: 12, lineHeight: 1.45, color: "var(--terracotta)", fontWeight: 600 }}>
                  <IconLabel name="alert" size={12}>{invoiceMsg || invoiceBlocker(o)}</IconLabel>
                </div>
              )}
            </div>
          )}


        <details><summary>Otras acciones: reembolso y cancelación</summary>
          <div style={{ display: "flex", gap: 8 }}>
            {o.paymentStatus === "paid" && (
              <>
                <button onClick={doRefund} className="btn" disabled={actionBusy === "refund"} style={{ flex: 1, padding: 10, fontSize: 12, background: "#fff", border: "1px solid var(--terracotta)", color: "var(--terracotta)", fontWeight: 700 }}>
                  {actionBusy === "refund" ? "..." : "↩︎ Reembolsar"}
                </button>
                <HelpTip align="right" text="Devuelves todo o una parte. Con tarjeta el reembolso es automático por Stripe; con Zelle lo coordinas a mano. Al cliente se le avisa por email." />
              </>
            )}
            {!cancelled && (
              <>
                <button onClick={doCancel} className="btn" disabled={actionBusy === "cancel"} style={{ flex: 1, padding: 10, fontSize: 12, background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .3)", color: "rgb(var(--ink-rgb) / .7)", fontWeight: 700 }}>
                  {actionBusy === "cancel" ? "..." : "✕ Cancelar"}
                </button>
                <HelpTip align="right" text="Cancela el pedido y avisa al cliente. Si estaba pagado, se reembolsa (tarjeta: automático; Zelle: a coordinar)." />
              </>
            )}
          </div>

        </details>
      </> },
      { key: "editar", label: "Productos y datos", content: cancelled ? <p>El pedido está cancelado. Sus datos se conservan para consulta.</p> : <EditarPedido key={editorVersion} embedded hideManagement order={o} open onClose={() => { setEditorVersion(n => n + 1); setActive("pedido"); }} onSave={actions.edit} onPayment={actions.payment} onStatus={status => actions.setStatus(o, status)} /> },
      { key: "notas", label: "Notas y avisos", content: <>

          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Nota interna <HelpTip align="left" text="Un recordatorio solo para el obrador (ej. “sin azúcar”, “llega 12:30”). El cliente no la ve." /></span>
            </div>
            <textarea
              className="field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Solo para el obrador…"
              style={{ width: "100%", resize: "vertical" }}
            />
            <button onClick={saveNote} className="btn" disabled={actionBusy === "note"} style={{ marginTop: 6, padding: "7px 14px", fontSize: 12, background: "var(--ink)", color: "var(--cream)" }}>
              {actionBusy === "note" ? "..." : noteSaved ? "✓ Guardada" : "Guardar nota"}
            </button>
          </div>

        <EmailHistory key={o.id} orderId={o.id} />
      </> },
    ]} />
  </div>;
}

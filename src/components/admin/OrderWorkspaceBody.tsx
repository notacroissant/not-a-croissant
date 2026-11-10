"use client";
import { useEffect, useRef, useState } from "react";
import type { Order, Fulfillment } from "@/lib/types";
import type { OrderActions, OrderWorkspaceTab } from "./orderWorkspaceTypes";
import { effectiveTimeSlot, timeSlotLabel, type TimeSlot } from "@/lib/serviceSchedule";
import OrderStatusBadge from "./OrderStatusBadge";
import { describeItems, fmtCents, formatOrderDate, formatAddress, mapsUrl } from "@/lib/format";
import { invoiceBlocker } from "@/lib/invoice";
import { zelleOrderConfirmed } from "@/lib/zelleConfirmation";
import { inboxOrderHref } from "@/lib/whatsappWorkspace";
import { telHref } from "@/lib/phone";
import Icon, { IconLabel } from "@/components/ui/Icon";
import HelpTip from "@/components/ui/HelpTip";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import EditarPedido, { EstadoYPago } from "./EditarPedido";
import PanelOrderWorkflow from "./OrderWorkflow";
import { ZelleVerifyCard } from "./PendingPayments";
import EmailHistory from "./EmailHistory";
import OrderResolutionActions from "./OrderResolutionActions";
import WorkTabs from "./WorkTabs";
import ManualOrderCustomerLink from "./ManualOrderCustomerLink";
import ManualOrderAddressReview from "./ManualOrderAddressReview";
import { adminOrderAttention, adminPaymentSummary } from "@/lib/adminOrderAttention";
import { adminOrderReadiness } from "@/lib/adminOrderReadiness";
import { useOrderDraft } from "./useOrderDraft";
import styles from "./orderOverview.module.css";
const PAY_LABEL: Record<string, string> = { apple: "Apple Pay", google: "Google Pay", card: "Tarjeta", zelle: "Zelle", cash: "Efectivo", other: "Otro" };

/** WhatsApp + call buttons for an order's customer phone (nothing if no phone). */
function ContactButtons({ order: o, onReturnToConversation }: { order: Order; onReturnToConversation?: () => void }) {
  if (!o.customerPhone) return null;
  return (
    <>
      {onReturnToConversation ? <button className="btn" onClick={onReturnToConversation} style={{ flex: 1 }}><IconLabel name="chat" size={14}>Volver al chat</IconLabel></button> : <a href={inboxOrderHref(o)} className="btn" style={{ flex: 1 }}><IconLabel name="chat" size={14}>WhatsApp en NOT</IconLabel></a>}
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

export default function OrderWorkspaceBody({ order: o, actions, onVerify, initialTab = "pedido", onReturnToConversation }: { onReturnToConversation?: () => void; initialTab?: OrderWorkspaceTab; order: Order; actions: OrderActions; onVerify: (order: Order) => Promise<void> }) {
  const fulfillment = o.fulfillment as Fulfillment;
  const cancelled = !!o.cancelledAt;
  const [active, setActive] = useState<string>(initialTab);
  const [editorVersion, setEditorVersion] = useState(0);
  const [error, setError] = useState("");
  const noteDraft = useOrderDraft(o.adminNote ?? "");
  const note = noteDraft.value;
  const actionLock = useRef(false);
  const tabs = useRef<HTMLDivElement>(null);
  const attention = adminOrderAttention(o);
  const payment = adminPaymentSummary(o);
  const [noteSaved, setNoteSaved] = useState(false);
  const [actionBusy, setActionBusy] = useState<"note" | "resolution" | "date" | "invoice" | null>(null);
  const [invoiceMsg, setInvoiceMsg] = useState("");

  const [dateSaved, setDateSaved] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const dateField = useRef<HTMLInputElement>(null);
  const customerShare = useRef<HTMLDetailsElement>(null);
  const readiness = adminOrderReadiness(o);
  const addressNeedsReview = !!o.manualCustomerAddressPending ||
    (o.fulfillment === "delivery" && !(o.address?.line1?.trim() && o.address?.city?.trim() && o.address?.zip?.trim()));
  const dateEditorVisible = !cancelled && o.paymentStatus !== "refunded" && o.status < 4 && (!o.confirmedDate || rescheduleOpen);
  function showNextAction() {
    if (attention.kind === "customer") {
      if (customerShare.current) customerShare.current.open = true;
      customerShare.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      return;
    }
    if (attention.kind === "date" && dateEditorVisible) {
      dateField.current?.focus({ preventScroll: true });
      dateField.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      return;
    }
    if (attention.tab) openTask(attention.tab);
  }
  const actionLabel = attention.kind === "customer" ? "Compartir enlace de pago"
    : attention.kind === "date" ? "Elegir y confirmar fecha"
    : attention.kind === "address" ? "Revisar dirección"
    : attention.kind === "proof" ? "Revisar Zelle"
    : attention.kind === "invoice" ? "Revisar factura"
    : attention.kind === "payment" ? "Revisar pago"
    : attention.kind === "fulfillment" ? "Acciones del obrador"
    : "Abrir siguiente paso";
  const effectiveSlot = effectiveTimeSlot(o);
  const deliveryDraft = useOrderDraft({ date: o.confirmedDate ?? o.pickupDate ?? "", slot: effectiveSlot },
    (a, b) => a.date === b.date && a.slot === b.slot);
  const { date: dateVal, slot: slotVal } = deliveryDraft.value;
  function setDateVal(date: string) { deliveryDraft.setValue({ ...deliveryDraft.value, date }); setDateSaved(false); }
  function setSlotVal(slot: TimeSlot | null) { deliveryDraft.setValue({ ...deliveryDraft.value, slot }); setDateSaved(false); }
  function selectTask(key: string) {
    setActive(key);
    requestAnimationFrame(() => {
      const selected = tabs.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]');
      selected?.focus({ preventScroll: true });
      const panelId = selected?.getAttribute("aria-controls");
      if (panelId) document.getElementById(panelId)?.scrollIntoView?.({ block: "start" });
    });
  }
  function openTask(key: string) {
    [...(tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])]
      .find(button => button.id.endsWith(`-tab-${key}`))?.click();
  }
  useEffect(() => {
    if (initialTab === "pedido") return;
    const frame = requestAnimationFrame(() => {
      tabs.current?.querySelector<HTMLElement>(`[role="tabpanel"][aria-labelledby$="-tab-${initialTab}"]`)?.scrollIntoView?.({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [initialTab]);

  async function confirmDate() {
    if (!dateVal || actionLock.current || deliveryDraft.conflict || addressNeedsReview || cancelled || o.paymentStatus === "refunded") return;
    actionLock.current = true;
    setError("");
    setActionBusy("date");
    setDateSaved(false);
    try {
      if (await actions.confirmDate(o, dateVal, slotVal)) {
        setDateSaved(true);
      } else setError("No se pudo confirmar la fecha. Revisa el pedido e inténtalo de nuevo.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      actionLock.current = false;
      setActionBusy(null);
    }
  }

  async function saveNote() {
    if (actionLock.current || noteDraft.conflict) return;
    actionLock.current = true;
    const submittedNote = note.trim();
    noteDraft.setValue(submittedNote);
    setError("");
    setActionBusy("note");
    setNoteSaved(false);
    try {
      if (await actions.saveNote(o, submittedNote)) {
        setNoteSaved(true);
      } else setError("No se pudo guardar la nota. Inténtalo de nuevo.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      actionLock.current = false;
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
    if (actionLock.current) return;
    const bloqueo = invoiceBlocker(o);
    if (bloqueo) {
      setInvoiceMsg(bloqueo);
      return;
    }
    if (!confirm(`¿Mandarle a ${o.customerEmail} la factura del pedido ${o.orderNum} por ${fmtCents(o.totalCents)}? La manda Stripe.`)) return;
    actionLock.current = true;
    setError("");
    setActionBusy("invoice");
    setInvoiceMsg("");
    try {
      const err = await actions.invoice(o);
      setInvoiceMsg(err ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el cambio. Inténtalo de nuevo.");
    } finally {
      actionLock.current = false;
      setActionBusy(null);
    }
  }

  return <div>
    <section className={styles.overview} aria-label="Resumen del pedido">
      <div className={styles.heading}><h3>{o.customerName}</h3><OrderStatusBadge order={o} /></div>
      {o.wholesale && <strong className={styles.eyebrow}>Pedido mayorista</strong>}
      <div className={styles.orderSummary}>
        <p className={styles.products}>{describeItems(o.items)}</p>
        <dl className={styles.facts}>
          <div><dt>Total · {PAY_LABEL[o.paymentMethod] ?? o.paymentMethod}</dt><dd>{fmtCents(o.totalCents)}<small>{payment.dueCents > 0 ? `Por cobrar ${fmtCents(payment.dueCents)}` : payment.label}</small></dd></div>
          <div><dt>{fulfillment === "delivery" ? "Entrega" : "Retiro"}</dt><dd>{o.confirmedDate || o.pickupDate || "Sin fecha"}<small>{o.confirmedDate ? "Confirmada" : o.pickupDate ? "Solicitada · sin confirmar" : "Por coordinar"} · {timeSlotLabel(effectiveSlot)}</small></dd></div>
        </dl>
      </div>
      <ol className={styles.readiness} aria-label="Dónde está este pedido">
        {readiness.map(step => <li key={step.id} data-state={step.state}>
          <span className={styles.stepName}>{step.name}</span>
          <strong>{step.title}</strong><small>{step.detail}</small>
        </li>)}
      </ol>
      <div className={styles.next} data-action={attention.kind}>
        <div className={styles.nextCopy}><span className={styles.eyebrow}>QUÉ TOCA HACER</span><strong>{attention.title}</strong><p>{attention.detail}</p></div>
        {(attention.tab || attention.kind === "customer") && <button type="button" className="btn btn-terracotta" disabled={!!actionBusy} onClick={showNextAction}>{actionLabel} →</button>}
        {!attention.tab && attention.kind !== "customer" && !cancelled && <span className={styles.waitingState}>Sin acción inmediata</span>}
      </div>
      {zelleOrderConfirmed(o) && o.paymentStatus !== "paid" && <p className={styles.bankNote}>Comprobante aceptado para producción; el ingreso bancario sigue pendiente de verificar.</p>}
      {o.confirmedDate && !cancelled && o.status < 4 && <button type="button" className={styles.reschedule} onClick={() => setRescheduleOpen(open => !open)}>{rescheduleOpen ? "Cerrar cambio de fecha" : "Cambiar fecha confirmada"} · Genera aviso al cliente</button>}
    </section>
    {dateEditorVisible && <section id="confirm-service-date" className={styles.dateAction} aria-label="Confirmar fecha del pedido">
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Fecha y franja {o.confirmedDate ? <Icon name="check" size={13} stroke={2.4} /> : "· a coordinar"} <HelpTip align="left" text="Pon la fecha final acordada. Confirmarla habilita el pago de delivery y NOT intentará avisar por email. No confirma un ingreso bancario." /></span>
            </div>
            <input ref={dateField} type="date" aria-label="Fecha acordada" className="field" disabled={!!actionBusy || addressNeedsReview} value={dateVal} onChange={(e) => setDateVal(e.target.value)} style={{ width: "100%" }} />
            <div style={{ marginTop: 10 }}><TimeSlotPicker value={slotVal} onChange={setSlotVal} confirmed /></div>
            {fulfillment === "delivery" && <p style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 6 }}>Una fecha fuera del calendario habitual se acuerda como excepción solo para este pedido.</p>}
            {o.pickupDate && !o.confirmedDate && (
              <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 4 }}>Preferida del cliente: {o.pickupDate}</div>
            )}
            {deliveryDraft.conflict && <div className={styles.conflict} role="alert"><p>La fecha o franja cambió mientras editabas. Tu borrador sigue aquí. Elige qué conservar antes de guardar.</p><div><button type="button" className="btn" onClick={() => { deliveryDraft.useRemote(); setDateSaved(false); }}>Cargar fecha guardada</button><button type="button" className="btn" onClick={deliveryDraft.keepDraft}>Conservar mi fecha</button></div></div>}
            <button onClick={confirmDate} className="btn btn-terracotta" disabled={!!actionBusy || !dateVal || deliveryDraft.conflict || addressNeedsReview} style={{ marginTop: 8, padding: "11px 14px", fontSize: 12 }}>
              {actionBusy === "date" ? "Guardando…" : dateSaved ? "✓ Fecha guardada" : o.confirmedDate ? "Actualizar y avisar al cliente" : "Confirmar fecha y avisar al cliente"}
            </button>
            {dateSaved && !deliveryDraft.conflict && <p role="status" className={styles.saveStatus}>Fecha y franja guardadas.</p>}
          </section>}
    {dateEditorVisible && <p className={styles.dateHelp}>{addressNeedsReview
      ? "Antes debes revisar o completar la dirección. No se puede aprobar aún."
      : fulfillment === "delivery"
        ? "Confirmar habilita el pago del delivery y prepara la notificación por email. NO significa que esté pagado."
        : "Confirmar guarda la fecha y prepara un aviso por email. No verifica ni cambia pagos pendientes."}</p>}
    <details ref={customerShare} className={styles.customerShare}><summary>Compartir enlace con el cliente <span aria-hidden="true">+</span></summary>
      <ManualOrderCustomerLink key={`customer-link:${o.id}`} order={o} />
    </details>
    {error && <p role="alert" style={{ color: "var(--terracotta)" }}>{error}</p>}
    <fieldset disabled={!!actionBusy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
    <div ref={tabs}><WorkTabs compact label="Gestionar pedido" activeKey={active} onSelect={selectTask} disabled={!!actionBusy} items={[
      { key: "pedido", label: "Pedido y entrega", shortLabel: "Entrega", content: <>
    {o.manualCustomerDetailsAt && <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 12.5, lineHeight: 1.5 }}>
      <strong>✓ Cliente completó sus datos</strong>
      {o.manualCustomerNote && <p style={{ marginTop: 6 }}>Mensaje del cliente: {o.manualCustomerNote}</p>}
      {o.manualCustomerAddressPending && <p style={{ marginTop: 6 }}>El cliente también envió una dirección para revisión.</p>}
    </div>}

    <ManualOrderAddressReview key={`address-review:${o.id}`} order={o} />



      {/* Fulfillment detail */}
      {fulfillment === "delivery" ? (
        <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "10px 12px", marginBottom: 12, fontSize: 12.5 }}>
          <div style={{ fontWeight: 700 }}><IconLabel name="truck" size={14}>A domicilio</IconLabel></div>
          <div style={{ color: "rgb(var(--ink-rgb) / .75)", marginTop: 2 }}>{o.address ? formatAddress(o.address) : "Dirección pendiente de completar"}</div>
          {o.address?.instructions && (
            <div style={{ color: "var(--text-faint)", fontStyle: "italic", marginTop: 2 }}>“{o.address.instructions}”</div>
          )}
          <DateLine order={o} mt={4} />
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            {o.address && <a href={mapsUrl(o.address)} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, background: "var(--ink)", color: "var(--cream)", padding: "8px 10px", fontSize: 12 }}>
              <IconLabel name="map" size={13}>Mapa</IconLabel>
            </a>}
            <ContactButtons order={o} onReturnToConversation={onReturnToConversation} />
          </div>
        </div>
      ) : (
        <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "10px 12px", marginBottom: 12, fontSize: 12.5 }}>
          <div style={{ fontWeight: 700 }}><IconLabel name="pin" size={14}>Retiro</IconLabel></div>
          <DateLine order={o} mt={2} />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <ContactButtons order={o} onReturnToConversation={onReturnToConversation} />
          </div>
        </div>
      )}


        {o.notes && <p><strong>Nota del cliente:</strong> {o.notes}</p>}
        {!cancelled && (o.status > 0 || !!o.confirmedDate && (o.paymentStatus === "paid" || zelleOrderConfirmed(o)))
          ? <div id="order-production-action"><PanelOrderWorkflow order={o} /></div>
          : !cancelled && <p className={styles.bankNote}>El obrador todavía no debe preparar este pedido. Antes confirma la fecha y comprueba el pago.</p>}

        {!cancelled && <details><summary>Corregir estado manualmente</summary><EstadoYPago mode="status" order={o} onPayment={actions.payment} onStatus={status => actions.setStatus(o, status)} /></details>}
      </> },
      { key: "pago", label: "Pago", content: <>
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

      {o.stripeInvoiceSyncReview && <p role="status" style={{ fontSize: 12.5, color: "var(--terracotta)" }}>{o.stripeInvoiceSyncReview}</p>}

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



      </> },
      { key: "editar", label: "Editar pedido", shortLabel: "Editar", content: cancelled ? <p>El pedido está cancelado. Sus datos se conservan para consulta.</p> : <EditarPedido key={editorVersion} embedded hideManagement order={o} open onClose={() => { setEditorVersion(n => n + 1); selectTask("pedido"); }} onSave={actions.edit} onPayment={actions.payment} onStatus={status => actions.setStatus(o, status)} /> },
      { key: "notas", label: "Notas y avisos", shortLabel: "Notas", content: <>

          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Nota interna <HelpTip align="left" text="Un recordatorio solo para el obrador (ej. “sin azúcar”, “llega 12:30”). El cliente no la ve." /></span>
            </div>
            <textarea
              className="field"
              value={note}
              aria-label="Nota interna"
              disabled={!!actionBusy}
              onChange={(e) => { noteDraft.setValue(e.target.value); setNoteSaved(false); }}
              rows={2}
              placeholder="Solo para el obrador…"
              style={{ width: "100%", resize: "vertical" }}
            />
            {noteDraft.conflict && <div className={styles.conflict} role="alert"><p>La nota guardada cambió mientras editabas. Tu borrador sigue aquí. Elige qué conservar antes de guardar.</p><div><button type="button" className="btn" onClick={() => { noteDraft.useRemote(); setNoteSaved(false); }}>Cargar nota guardada</button><button type="button" className="btn" onClick={noteDraft.keepDraft}>Conservar mi nota</button></div></div>}
            <button onClick={saveNote} className="btn" disabled={!!actionBusy || noteDraft.conflict} style={{ marginTop: 6, padding: "7px 14px", fontSize: 12, background: "var(--ink)", color: "var(--cream)" }}>
              {actionBusy === "note" ? "Guardando…" : noteSaved ? "✓ Guardada" : "Guardar nota"}
            </button>
            {noteSaved && !noteDraft.conflict && <p role="status" className={styles.saveStatus}>Nota guardada.</p>}
          </div>

        {o.createdAt > 0 && <p className={styles.products}>Pedido creado el {formatOrderDate(o.createdAt)}.</p>}
        <EmailHistory key={o.id} orderId={o.id} />
      </> },
    ]} /></div>
    </fieldset>
    <details className={styles.secondary}><summary>Cancelar o reembolsar</summary>
    <OrderResolutionActions order={o} actions={actions} disabled={!!actionBusy && actionBusy !== "resolution"} onBusy={busy => setActionBusy(busy ? "resolution" : null)} />
    </details>
  </div>;
}


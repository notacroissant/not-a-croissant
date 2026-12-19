"use client";
import DeliveryPhotoView from "@/components/DeliveryPhotoView";
import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { validContactPhone } from "@/lib/contactPhone";
import ZelleInstructions from "@/components/portal/ZelleInstructions";
const StripePayment = dynamic(() => import("@/components/portal/StripePayment"), { ssr: false });
import { useI18n } from "@/context/I18nContext";
import { compressImage, DOC_OPTS } from "@/lib/imageCompress";
import { fmtCents } from "@/lib/format";
import { customerOrderStatus, type CustomerOrderSummary, type LockedOrderLink } from "@/lib/customerOrderSummary";
import { serviceDateLabel, orderTimeWindowLabel } from "@/lib/serviceSchedule";
import styles from "./tracking.module.css";
import { customerOrderNextStep } from "@/lib/customerOrderNextStep";
import { ORDER_SUPPORT_EMAIL } from "@/lib/orderSupport";
import OrderLinkVerification from "@/components/portal/OrderLinkVerification";
import PickupDetails from "@/components/portal/PickupDetails";
import { pickupDetailsCopy } from "@/lib/pickupDetails";
import { readManualOrderAccess, rememberManualOrderAccess, forgetManualOrderAccess, manualOrderPrivateUrl, type ManualOrderAccess as Access } from "@/lib/manualOrderAccessClient";

const EMPTY = { line1: "", line2: "", city: "New York", zip: "", instructions: "" };
const addressText = (value: CustomerOrderSummary["address"]) => value ? [value.line1, value.line2, value.city, value.zip].filter(Boolean).join(", ") : "";

export default function CompleteOrderPage() {
  const { locale } = useI18n(), en = locale === "en";
  const [access, setAccess] = useState<Access | null>(null);
  const [order, setOrder] = useState<CustomerOrderSummary | null>(null);
  const [locked, setLocked] = useState<LockedOrderLink | null>(null);
  const [verificationVersion, setVerificationVersion] = useState(0);
  const [loading, setLoading] = useState(true), [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false), [uploading, setUploading] = useState(false);
  const [invalidLink, setInvalidLink] = useState(false), [readError, setReadError] = useState(false);
  const [error, setError] = useState(""), [message, setMessage] = useState("");
  const [updatedAt, setUpdatedAt] = useState<number | null>(null), [editOpen, setEditOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [paying, setPaying] = useState(false), [paymentOpen, setPaymentOpen] = useState(false);
  const [payment, setPayment] = useState<{ method: "card" | "zelle"; totalCents: number; clientSecret?: string } | null>(null);
  const currentAccess = useRef(access); currentAccess.current = access;
  const [name, setName] = useState(""), [phone, setPhone] = useState(""), [note, setNote] = useState("");
  const [address, setAddress] = useState(EMPTY), [file, setFile] = useState<File | null>(null);
  const dirty = useRef(false), writing = useRef(false), refresh = useRef<() => Promise<void>>(async () => {});
  const revision = useRef(0), abortRead = useRef<AbortController | null>(null), mounted = useRef(true);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    function open() {
      const url = new URL(window.location.href);
      // Accessing sessionStorage itself can throw in restricted browsers.
      let next: Access | null = null;
      try { next = readManualOrderAccess(url, window.sessionStorage); }
      catch {
        const match = url.hash.slice(1).match(/^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{43})$/);
        if (match) next = { orderId: match[1], token: match[2] };
      }
      if (next) {
        try {
          rememberManualOrderAccess(next, sessionStorage);
          url.hash = ""; url.searchParams.set("order", next.orderId);
          window.history.replaceState(window.history.state, "", url.pathname + url.search);
        } catch { /* The fragment can remain for reload if browser storage is unavailable. */ }
      }
      setCopyStatus("");
      setAccess(previous => previous?.orderId === next?.orderId && previous?.token === next?.token ? previous : next);
      if (!next) { setOrder(null); setLocked(null); setInvalidLink(true); setLoading(false); }
    }
    open(); window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  useEffect(() => {
    if (!access) return;
    let active = true, inFlight = false, denied = false, lastAttempt = 0;
    dirty.current = false; setPayment(null); setPaymentOpen(false); setOrder(null); setLocked(null); setLoading(true); setInvalidLink(false); setReadError(false); setEditOpen(false); setMessage(""); setError("");
    async function read(force = false) {
      if (!active || denied || inFlight || writing.current || document.visibilityState === "hidden" && !force) return;
      if (!force && Date.now() - lastAttempt < 5000) return;
      inFlight = true; lastAttempt = Date.now(); setRefreshing(true);
      const current = revision.current, controller = new AbortController(); abortRead.current = controller;
      const timeout = window.setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await fetch("/api/manual-order-complete", {
          method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal: controller.signal,
          body: JSON.stringify({ action: "read", ...access }),
        });
        if (!active || current !== revision.current) return;
        if (res.status === 403 || res.status === 404) {
          try { forgetManualOrderAccess(access!, sessionStorage); } catch { /* Restricted storage. */ }
          denied = true; setOrder(null); setLocked(null); setInvalidLink(true); return;
        }
        if (!res.ok) throw new Error("Read unavailable");
        const value = await res.json() as CustomerOrderSummary | LockedOrderLink;
        if (!active || current !== revision.current) return;
        if ("verified" in value) {
          dirty.current = false;
          setOrder(null); setLocked(value); setReadError(false); setEditOpen(false);
          setPayment(null); setPaymentOpen(false); setFile(null);
          setName(""); setPhone(""); setAddress(EMPTY); setNote("");
          return;
        }
        setLocked(null);
        setPayment(previous => previous && value.canChangePayment && value.paymentMethod === previous.method && value.totalCents === previous.totalCents ? previous : null);
        setOrder(value); setUpdatedAt(Date.now()); setReadError(false);
        if (!dirty.current) {
          setName(value.customerName || ""); setPhone(value.customerPhone || ""); setNote(value.submittedNote || "");
          const a = value.pendingAddress || value.address;
          setAddress(a ? { line1: a.line1 || "", line2: a.line2 || "", city: a.city || "New York", zip: a.zip || "", instructions: a.instructions || "" } : EMPTY);
        }
      } catch { if (active && current === revision.current) setReadError(true); }
      finally { window.clearTimeout(timeout); inFlight = false; if (active) { setLoading(false); setRefreshing(false); } }
    }
    refresh.current = () => read(true);
    void read(true);
    const interval = window.setInterval(() => { void read(); }, 60_000);
    const onFocus = () => { void read(); };
    window.addEventListener("focus", onFocus); document.addEventListener("visibilitychange", onFocus);
    return () => { active = false; abortRead.current?.abort(); window.clearInterval(interval); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus); refresh.current = async () => {}; };
  }, [access, verificationVersion]);

  async function save() {
    if (!access || !order?.canEditDetails || writing.current) return;
    if (!validContactPhone(phone)) { setError(en ? "Enter a valid phone number, including the country code for international numbers." : "Introduce un teléfono válido, con prefijo de país si es internacional."); return; }
    writing.current = true; revision.current++; abortRead.current?.abort(); setSaving(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/manual-order-complete", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", ...access, customerName: name, customerPhone: phone, ...(order.fulfillment === "delivery" ? { address } : {}), note }) });
      if (!res.ok) throw new Error(en ? "Your details could not be saved. Check the fields and try again." : "No se guardaron los datos. Revisa los campos e inténtalo de nuevo.");
      if (!mounted.current) return;
      dirty.current = false; setEditOpen(false);
      setMessage(en ? "Details saved. Address changes require our approval." : "Datos guardados. Los cambios de dirección requieren nuestra aprobación.");
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "Error"); }
    finally { writing.current = false; if (mounted.current) { setSaving(false); await refresh.current(); } }
  }
  async function changePayment(method: "card" | "zelle") {
    if (!access || !order?.canChangePayment || writing.current) return;
    const scope = access;
    const current = () => mounted.current && currentAccess.current?.orderId === scope.orderId && currentAccess.current?.token === scope.token;
    writing.current = true; revision.current++; abortRead.current?.abort(); setPaying(true); setPayment(null); setError(""); setMessage("");
    try {
      const res = await fetch("/api/manual-order-pay", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...scope, method }) });
      const data = await res.json();
      if (!current()) return;
      if (!res.ok) throw new Error(en ? "We could not change the payment method. Refresh your order; if you already paid, do not pay again." : "No pudimos cambiar el método. Actualiza el pedido; si ya pagaste, no vuelvas a pagar.");
      if (!Number.isSafeInteger(data.totalCents) || data.totalCents <= 0 || !Number.isSafeInteger(data.cardFeeCents) || data.cardFeeCents < 0 || method === "card" && typeof data.clientSecret !== "string") throw new Error(en ? "Could not open payment. Refresh your order." : "No pudimos abrir el pago. Actualiza el pedido.");
      setOrder(previous => previous ? { ...previous, paymentMethod: method, paymentStatus: "pending", totalCents: data.totalCents, cardFeeCents: data.cardFeeCents, canUploadProof: method === "zelle" } : previous);
      setPayment({ method, totalCents: data.totalCents, clientSecret: data.clientSecret });
      setMessage(en ? "Payment method updated for this order. Payment is still pending." : "Método actualizado en este pedido. El pago sigue pendiente.");
    } catch (e) { if (current()) setError(e instanceof Error ? e.message : "Error"); }
    finally { writing.current = false; if (mounted.current) { setPaying(false); await refresh.current(); } }
  }
  async function upload() {
    if (!access || !order?.canUploadProof || !file || writing.current) return;
    writing.current = true; revision.current++; abortRead.current?.abort(); setUploading(true); setError(""); setMessage("");
    try {
      if (!file.type.startsWith("image/")) throw new Error(en ? "Choose a photo or screenshot." : "Selecciona una foto o captura.");
      const small = await compressImage(file, DOC_OPTS);
      const form = new FormData(); form.append("orderId", access.orderId); form.append("token", access.token); form.append("file", small);
      const res = await fetch("/api/manual-order-proof", { method: "POST", body: form });
      if (!res.ok) throw new Error(en ? "The receipt could not be submitted. Refresh the order before trying again." : "No se pudo adjuntar el comprobante. Actualiza el pedido antes de reintentar.");
      if (!mounted.current) return;
      setFile(null); setMessage(en ? "Receipt received. Payment is still pending bank verification. Do not pay again." : "Comprobante recibido. El pago sigue pendiente de verificación bancaria. No vuelvas a pagar.");
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "Error"); }
    finally { writing.current = false; if (mounted.current) { setUploading(false); await refresh.current(); } }
  }
  function edit() { setEditOpen(true); window.setTimeout(() => { nameInput.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }); nameInput.current?.focus({ preventScroll: true }); }, 0); }
  /** Scroll to the payment card without changing the capability-bearing URL fragment. */
  function focusOrderSection(id: "order-payment" | "order-details") {
    const section = document.getElementById(id);
    if (!section) return;
    section.focus({ preventScroll: true });
    section.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }
  const field = (title: string, value: string, set: (value: string) => void, extra: InputHTMLAttributes<HTMLInputElement> = {}) =>
    <label className={styles.field}>{title}<input className="field" value={value} onChange={event => { dirty.current = true; set(event.target.value); }} {...extra} /></label>;
  const changeAddress = (key: keyof typeof EMPTY, value: string) => setAddress(previous => ({ ...previous, [key]: value }));
  const paymentLabels: Record<string, string> = en ? { paid: "Paid", pending: "Payment pending", failed: "Payment failed", refunded: "Refunded" } : { paid: "Pagado", pending: "Pago pendiente", failed: "Pago fallido", refunded: "Reembolsado" };
  const methods: Record<string, string> = en ? { card: "Card", apple: "Apple Pay", google: "Google Pay", zelle: "Zelle", cash: "Cash", other: "Other" } : { card: "Tarjeta", apple: "Apple Pay", google: "Google Pay", zelle: "Zelle", cash: "Efectivo", other: "Otro" };
  const stages = order?.fulfillment === "pickup" ? [0, 1, 2, 4] : [0, 1, 2, 3, 4];
  const nextStep = order ? customerOrderNextStep(order, locale) : null;
  // Customer's primary state is what they must do, not the production stage 0.
  const customerHeadline = order ? (
    order.cancelled ? customerOrderStatus(order, locale)
      : nextStep?.action === "details" ? (en ? "Complete your details" : "Completa tus datos")
      : order.status === 0 && order.paymentStatus === "pending" && order.proofReceived ? (en ? "Zelle receipt under review" : "Comprobante Zelle en revisión")
      : order.status === 0 && order.paymentStatus === "pending" && order.fulfillment === "delivery" && !order.confirmedDate ? (en ? "Delivery date to confirm" : "Entrega por confirmar")
      : order.status === 0 && order.paymentStatus === "pending" && order.paymentMethod === "zelle" && order.canUploadProof ? (en ? "Zelle payment pending" : "Pago por Zelle pendiente")
      : order.status === 0 && order.paymentStatus === "pending" && order.canChangePayment ? (en ? "Payment pending" : "Pago pendiente")
      : order.paymentStatus === "paid" && order.status === 0 ? (en ? "Payment confirmed" : "Pago confirmado")
      : customerOrderStatus(order, locale)
  ) : "";
  const supportHref = `mailto:${ORDER_SUPPORT_EMAIL}?subject=${encodeURIComponent(en ? "Help with my order" : "Ayuda con mi pedido")}`;
  async function copyPrivateLink() {
    if (!access || !order || invalidLink) return;
    try {
      await navigator.clipboard.writeText(manualOrderPrivateUrl(access, window.location.origin, locale));
      setCopyStatus(en ? "Tracking link copied." : "Enlace de seguimiento copiado.");
    } catch {
      setCopyStatus(en ? "Could not copy. Keep the original link you received by message or email; the address bar does not contain your full access link." : "No pudimos copiarlo. Conserva el enlace original del mensaje o correo; la barra del navegador no contiene el enlace completo de acceso.");
    }
  }

  return <main className={styles.page}>
    <header className={styles.header}><Link href="/" className={styles.brand}>NOT A CROISSANT</Link><span>{en ? "Private order link" : "Enlace privado del pedido"}</span></header>
    <h1 className={styles.pageTitle}>{en ? "Your order" : "Tu pedido"}{(order || locked) && <small>{order?.orderNum ?? locked?.tracking.orderNum}</small>}</h1>
    {loading ? <p role="status">{en ? "Loading your order…" : "Cargando tu pedido…"}</p> : locked && access ? <OrderLinkVerification key={access.token} locked={locked} credentials={access} locale={locale} endpoint="/api/manual-order-complete" onVerified={() => setVerificationVersion(version => version + 1)} /> : !order ? <section className={styles.card}>
      <h2>{en ? "Let's help you access your order" : "Vamos a ayudarte a ver tu pedido"}</h2>
      <p role="alert">{invalidLink ? (en ? "We cannot open your order with this access. It may be incomplete, replaced or expired." : "No podemos abrir tu pedido con este acceso. Puede estar incompleto, reemplazado o caducado.") : (en ? "We could not load your order. Please try again." : "No pudimos cargar tu pedido. Inténtalo de nuevo.")}</p>
      <p>{en ? "This message does not mean your order was cancelled. Do not place another order or pay again to regain access." : "Este mensaje no significa que tu pedido se haya cancelado. No hagas otro pedido ni vuelvas a pagar para recuperar el acceso."}</p>
      {invalidLink && <><p>{en ? "First, reopen the original link from your message or email. If it still does not work, contact us so we can verify your details and help you regain access." : "Primero, abre el enlace original del mensaje o correo. Si sigue sin funcionar, escríbenos para verificar tus datos y ayudarte a recuperar el acceso."}</p><a className="btn btn-terracotta" href={supportHref}>{en ? "Get help with access" : "Pedir ayuda con el acceso"}</a></>}
      {!invalidLink && <button className="btn" disabled={refreshing} onClick={() => void refresh.current()}>{en ? "Retry" : "Reintentar"}</button>}
    </section> : <>
      <section className={`${styles.card} ${styles.status}`} aria-label={en ? "Order status" : "Estado del pedido"}>
        <span className={styles.eyebrow}>{en ? "YOUR ORDER" : "TU PEDIDO"} · {order.orderNum}</span>
        <h2 aria-live="polite">{customerHeadline}</h2>
        {order.deliveryPhotoAt && access && <DeliveryPhotoView key={access.orderId + order.deliveryPhotoAt} access={access} locale={locale} />}
        {nextStep && !readError && <div className={styles.nextStep} aria-label={en ? "Next step" : "Siguiente paso"}>
          <strong className={styles.nextStepTitle}>{en ? "WHAT TO DO NEXT" : "QUÉ HACER AHORA"}</strong>
          <p>{nextStep.message}</p>
          {nextStep.action === "details" && <button type="button" className="btn btn-terracotta" onClick={edit}>{en ? "Complete my details" : "Completar mis datos"}</button>}
          {nextStep.action === "payment" && <button type="button" className="btn btn-terracotta" aria-controls="order-payment" onClick={() => focusOrderSection("order-payment")}>
            {order.paymentMethod === "zelle" && order.canUploadProof ? (en ? "See Zelle payment details" : "Ver datos para pagar por Zelle") : (en ? "Go to payment" : "Ir al pago")}
          </button>}
        </div>}
        {!order.cancelled && <details className={styles.progressDisclosure}>
          <summary>{en ? "Track order progress" : "Ver progreso del pedido"} <span aria-hidden="true">+</span></summary>
          <ol className={styles.steps} aria-label={en ? "Order progress" : "Progreso del pedido"}>
            {stages.map(step => <li key={step} data-done={step <= order.status} aria-current={step === order.status ? "step" : undefined}>
              <span aria-hidden="true">{step < order.status ? "✓" : "●"}</span>{customerOrderStatus({ ...order, status: step as CustomerOrderSummary["status"] }, locale)}
            </li>)}
          </ol>
          <small>{en ? "Production starts when your payment and delivery details are confirmed." : "La producción comienza cuando el pago y los datos de entrega están confirmados."}</small>
        </details>}
        <div className={styles.refresh}>
          <small>{readError ? (en ? "Could not refresh. Showing the last saved view." : "No se pudo actualizar. Mostramos la última consulta.") : updatedAt ? (en ? "Last checked " : "Última actualización ") + new Date(updatedAt).toLocaleTimeString(en ? "en-US" : "es-US", { hour: "2-digit", minute: "2-digit" }) : ""}</small>
          <button className="btn" type="button" disabled={refreshing || saving || uploading || paying} onClick={() => void refresh.current()}>{refreshing ? (en ? "Updating…" : "Actualizando…") : (en ? "Refresh" : "Actualizar")}</button>
        </div>
      </section>
      <section id="order-payment" tabIndex={-1} className={`${styles.card} ${styles.paymentCard}`} aria-label={en ? "Payment" : "Pago"}>
        <div className={styles.paymentHeading}><div><span className={styles.eyebrow}>{en ? "PAYMENT" : "PAGO"}</span><h2>{order.paymentStatus === "pending" && order.canUploadProof ? (en ? "Pay with Zelle" : "Pagar por Zelle") : (en ? "Payment" : "Pago")}</h2></div><strong>{fmtCents(order.totalCents)}</strong></div>
        <p className={styles.paymentStatus}><strong>{paymentLabels[order.paymentStatus] || order.paymentStatus}</strong> · {methods[order.paymentMethod] || order.paymentMethod}</p>
        {order.balanceDueCents > 0 && <p className={styles.notice}>{en ? "Additional balance due: " : "Diferencia pendiente: "}{fmtCents(order.balanceDueCents)}</p>}
        {order.paymentStatus === "paid" ? <p>{en ? "Payment is confirmed. No further receipt is needed." : "El pago está confirmado. No necesitas enviar otro comprobante."}</p> : order.proofReceived && order.paymentStatus === "pending" ? <p>{en ? "Receipt received · awaiting bank verification. Do not pay again." : "Comprobante recibido · pendiente de verificación bancaria. No vuelvas a pagar."}</p> : null}
        {order.paymentBlocker === "phone" && <button className="btn" onClick={edit}>{en ? "Add your phone to continue to payment" : "Añade tu teléfono para continuar al pago"}</button>}
        {order.paymentBlocker === "invoice" && <p>{en ? "This order has a Stripe invoice. Contact us to change the payment method without paying twice." : "Este pedido tiene una factura de Stripe. Contáctanos para cambiar el método sin duplicar el pago."}</p>}
        {order.canUploadProof && <div className={styles.zelleFlow} aria-label={en ? "Pay with Zelle and upload receipt" : "Pagar por Zelle y subir comprobante"}>
          <div className={styles.zelleIntro}><strong>{en ? "Two steps to finish" : "Dos pasos para terminar"}</strong><p>{en ? "Send the transfer to the recipient below, then upload the screenshot. If you already paid, do not transfer again." : "Transfiere al destinatario indicado y después envía la captura. Si ya pagaste, no vuelvas a transferir."}</p></div>
          <ZelleInstructions orderNum={order.orderNum} totalCents={order.totalCents} />
          <div className={styles.uploadStep} id="zelle-upload">
            <h3>{en ? "2 · Upload your Zelle receipt" : "2 · Sube tu comprobante de Zelle"}</h3>
            <p>{en ? "Once you've sent the transfer, attach a screenshot showing the recipient, full amount, date and confirmation number. We will verify it against our bank account." : "Después de transferir, adjunta una captura con el destinatario, importe completo, fecha y número de confirmación. Lo verificaremos en nuestra cuenta bancaria."}</p>
            <label className={styles.proofField}>{en ? "Choose receipt photo or screenshot" : "Elegir foto o captura del comprobante"}
              <input type="file" accept="image/*" disabled={uploading || saving || paying} onChange={event => setFile(event.target.files?.[0] || null)} />
            </label>
            {file && <p className={styles.selectedFile} role="status">{en ? "Selected" : "Seleccionado"}: {file.name}</p>}
            <button className="btn btn-terracotta" disabled={!file || uploading || saving || paying} onClick={() => void upload()}>{uploading ? (en ? "Uploading…" : "Subiendo…") : (en ? "Send Zelle receipt" : "Enviar comprobante de Zelle")}</button>
            <small>{en ? "Your order stays pending until the payment is verified; uploading a receipt does not confirm payment." : "El pedido sigue pendiente hasta verificar el ingreso; subir el comprobante no confirma el pago."}</small>
          </div>
        </div>}
        {order.canChangePayment && <div className={styles.form}>
          <button className="btn" disabled={paying || saving || uploading} aria-expanded={paymentOpen} onClick={() => setPaymentOpen(open => !open)}>{en ? "Change payment method / Pay" : "Cambiar método de pago / Pagar"}</button>
          {paymentOpen && <>
            <p>{en ? "Choose how to pay for this order. Only continue if you have not paid yet. Any card fee is included in the total shown before you pay." : "Elige cómo pagar este pedido. Continúa solo si todavía no pagaste. Cualquier cargo por tarjeta se incluye en el total antes de pagar."}</p>
            <button className="btn" disabled={paying || saving || uploading} onClick={() => void changePayment("zelle")}>Zelle</button>
            <button className="btn btn-terracotta" disabled={paying || saving || uploading} onClick={() => void changePayment("card")}>{en ? "Card / Apple Pay" : "Tarjeta / Apple Pay"}</button>
            <small>{en ? "Apple Pay appears on compatible devices." : "Apple Pay aparece en dispositivos compatibles."}</small>
          </>}
          {paying && <p role="status">{en ? "Updating payment…" : "Actualizando pago…"}</p>}
          {payment?.method === "card" && payment.clientSecret && access && <StripePayment key={payment.clientSecret} clientSecret={payment.clientSecret} totalCents={payment.totalCents}
            returnUrl={manualOrderPrivateUrl(access, window.location.origin, locale)} onSuccess={() => { setPayment(null); setPaymentOpen(false); setMessage(en ? "Payment submitted. Waiting for confirmation; do not pay again." : "Pago enviado. Esperando confirmación; no vuelvas a pagar."); void refresh.current(); }} />}
        </div>}
      </section>
      <section className={styles.card} aria-label={en ? "Delivery or pickup" : "Entrega o retiro"}>
        <h2>{order.fulfillment === "delivery" ? (en ? "Delivery" : "Entrega") : (en ? "Pickup" : "Retiro")}</h2>
        <strong>{order.date ? serviceDateLabel(order.date, locale) : (en ? "Date pending confirmation" : "Fecha por confirmar")}</strong>
        <p className={styles.muted}>{order.confirmedDate ? (en ? "Confirmed date" : "Fecha confirmada") : (en ? "Requested date · awaiting confirmation" : "Fecha solicitada · pendiente de confirmación")} · {orderTimeWindowLabel(order, locale)}</p>
        {order.fulfillment === "delivery" && <><p>{addressText(order.address) || (en ? "Delivery address not yet confirmed." : "Dirección de entrega aún sin confirmar.")}</p>{order.address?.instructions && <p className={styles.muted}>{order.address.instructions}</p>}</>}
        {order.fulfillment === "pickup" && !order.cancelled && order.paymentStatus !== "refunded" && (order.pickupDetails
          ? <PickupDetails details={order.pickupDetails} locale={locale} />
          : <p className={styles.muted}>{order.paymentStatus === "paid" ? pickupDetailsCopy(locale).unavailable : pickupDetailsCopy(locale).pending}</p>)}
        {order.pendingAddress && <div className={styles.notice}><strong>{en ? "Address change pending review" : "Cambio de dirección pendiente de revisión"}</strong><p>{addressText(order.pendingAddress)}</p><small>{en ? "The delivery address above has not changed yet." : "La dirección de entrega anterior todavía no ha cambiado."}</small></div>}
      </section>
      <section className={styles.card} aria-label={en ? "Order details" : "Detalle del pedido"}><h2>{en ? "What you ordered" : "Lo que pediste"}</h2>
        <ul className={styles.items}>{order.items.map((item, index) => <li key={index}><span><b>{item.name}</b><small>{item.qty} {item.unit === "dozen" ? (en ? "dozen(s)" : "docena(s)") : (en ? "piece(s)" : "unidad(es)")}{item.gift ? (en ? " · Gift" : " · Regalo") : ""}</small></span><strong>{fmtCents(item.lineTotalCents)}</strong></li>)}</ul>
        <dl className={styles.totals}><div><dt>Subtotal</dt><dd>{fmtCents(order.subtotalCents)}</dd></div>{order.discountCents > 0 && <div><dt>{en ? "Discount" : "Descuento"}</dt><dd>−{fmtCents(order.discountCents)}</dd></div>}{order.fulfillment === "delivery" && <div><dt>{en ? "Delivery" : "Envío"}</dt><dd>{fmtCents(order.deliveryFeeCents)}</dd></div>}{order.cardFeeCents > 0 && <div><dt>{en ? "Card fee" : "Cargo por tarjeta"}</dt><dd>{fmtCents(order.cardFeeCents)}</dd></div>}<div className={styles.total}><dt>Total</dt><dd>{fmtCents(order.totalCents)}</dd></div>{order.tipCents > 0 && <div><dt>{en ? "Tip (separate)" : "Propina (aparte)"}</dt><dd>{fmtCents(order.tipCents)}</dd></div>}{order.refundedCents > 0 && <div><dt>{en ? "Refunded amount" : "Importe reembolsado"}</dt><dd>{fmtCents(order.refundedCents)}</dd></div>}</dl>
      </section>
      <section id="order-details" tabIndex={-1} className={styles.card}><h2>{en ? "Your details" : "Tus datos"}</h2><p>{order.customerName || "—"}</p>{order.customerEmail && <p className={styles.wrap}>{order.customerEmail}</p>}{order.customerPhone && <p>{order.customerPhone}</p>}{order.customerNote && <p><strong>{en ? "Order note: " : "Nota del pedido: "}</strong>{order.customerNote}</p>}{order.submittedNote && <p><strong>{en ? "Your message: " : "Tu mensaje: "}</strong>{order.submittedNote}</p>}
        {order.canEditDetails && <><button className="btn" onClick={() => editOpen ? setEditOpen(false) : edit()} aria-expanded={editOpen}>{editOpen ? (en ? "Close editing" : "Cerrar edición") : (en ? "Edit my details" : "Editar mis datos")}</button>{editOpen && <form className={styles.form} onSubmit={event => { event.preventDefault(); void save(); }}><label className={styles.field}>{en ? "Name" : "Nombre"}<input ref={nameInput} className="field" autoComplete="name" required minLength={2} maxLength={100} value={name} onChange={event => { dirty.current = true; setName(event.target.value); }} /></label>
          {field(en ? "Phone (required)" : "Teléfono (obligatorio)", phone, setPhone, { type: "tel", autoComplete: "tel", inputMode: "tel", required: true, maxLength: 40, placeholder: "+1 212 555 0100" })}
          {order.fulfillment === "delivery" && <>{field(en ? "Street and number" : "Calle y número", address.line1, value => changeAddress("line1", value), { required: true, maxLength: 140 })}{field(en ? "Apartment / floor" : "Apartamento / piso", address.line2, value => changeAddress("line2", value), { maxLength: 80 })}{field(en ? "City" : "Ciudad", address.city, value => changeAddress("city", value), { required: true, maxLength: 80 })}{field(en ? "ZIP code" : "Código postal", address.zip, value => changeAddress("zip", value), { required: true, inputMode: "numeric", pattern: "[0-9]{5}(-[0-9]{4})?" })}{field(en ? "Delivery instructions" : "Instrucciones de entrega", address.instructions, value => changeAddress("instructions", value), { maxLength: 240 })}<small>{en ? "Address changes need our approval before affecting delivery." : "Los cambios de dirección necesitan nuestra aprobación antes de modificar la entrega."}</small></>}
          <label className={styles.field}>{en ? "Message (optional)" : "Mensaje (opcional)"}<textarea className="field" rows={3} maxLength={600} value={note} onChange={event => { dirty.current = true; setNote(event.target.value); }} /></label><button type="submit" className="btn btn-terracotta" disabled={saving || uploading || paying}>{saving ? (en ? "Saving…" : "Guardando…") : (en ? "Save my details" : "Guardar mis datos")}</button>
        </form>}</>}
      </section>
      {message && <p role="status" className={styles.notice}>{message}</p>}{error && <p role="alert" className={styles.notice}>{error}</p>}
      <section className={styles.card} aria-label={en ? "Order help" : "Ayuda con el pedido"}>
        <h2>{en ? "Your order, at hand" : "Tu pedido, a mano"}</h2>
        <p className={styles.muted}>{en ? "Keep the original link or copy it to check the status later." : "Conserva el enlace original o cópialo para consultar el estado más adelante."}</p>
        <button className="btn" onClick={() => void copyPrivateLink()}>{en ? "Copy my private link" : "Copiar mi enlace privado"}</button>
        {copyStatus && <p role="status">{copyStatus}</p>}
        <a className="btn" href={supportHref}>{en ? "Help with my order" : "Necesito ayuda con mi pedido"}</a>
      </section>
    </>}
  </main>;
}


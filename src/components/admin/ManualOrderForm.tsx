"use client";
import type { WhatsappOrderDraft } from "@/lib/whatsappOrderDraft";
import type { CustomerMeta } from "@/app/api/admin/customer-meta/route";
import { termsForContact } from "@/lib/adminCustomers";
import { agreement, nyDay, type PaymentTerms } from "@/lib/paymentTerms";
import { DueChoice, initialChoice, resolveChoice } from "./PaymentTerms";
import { validLedgerDate } from "@/lib/accounting";
import { newYorkDateTime, parseNewYorkDateTime, validPaymentDate } from "@/lib/paymentDate";
import { fourWeeklyDates, prepaidAmountError } from "@/lib/prepaidPlan";
import PrepaidPlanFields from "@/components/admin/PrepaidPlanFields";

import ShareOrderLink from "@/components/admin/ShareOrderLink";
import { useEffect, useMemo, useRef, useState } from "react";
import { useOrderCatalog, wholesaleLabel } from "./useOrderCatalog";
import { useAuth } from "@/context/AuthContext";
import { normalizeCode } from "@/lib/coupon";
import { isThanksgivingCode, THANKSGIVING_DELIVERY_DATE } from "@/lib/thanksgivingCheckout";
import {
  lineTotalCents,
  missingWholesale,
  smallestStep,
  snapQtyAdmin,
  wholesaleView,
} from "@/lib/catalog";
import { fmtCents, toDateInput } from "@/lib/format";
import { formatPhoneDisplay, formatPhoneInput } from "@/lib/phone";
import SectionLabel from "@/components/ui/SectionLabel";
import HelpTip from "@/components/ui/HelpTip";
import { IconLabel } from "@/components/ui/Icon";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import { deliveryDateWarning, type TimeSlot } from "@/lib/serviceSchedule";
import DireccionAdmin from "@/components/admin/DireccionAdmin";
import DeliveryAreaException from "./DeliveryAreaException";
import { useStoreConfig } from "@/components/useStoreConfig";
import type { Order, Product } from "@/lib/types";
import QtyStepper from "@/components/ui/QtyStepper";
import Sheet from "@/components/ui/Sheet";
import { useZelleProofAdmin } from "@/components/admin/useZelleProofAdmin";
import {
  fichasRapidas,
  buscarFichas,
  direccionCorta,
  type FichaRapida,
} from "@/lib/clienteConocido";

const MANUAL_PAY = [
  { v: "cash", l: "Efectivo" },
  { v: "zelle", l: "Zelle" },
  { v: "card", l: "Tarjeta" },
  { v: "other", l: "Otro" },
];

function ListaDePrecios({
  wholesale,
  onChange,
  sinMayorista,
}: {
  wholesale: boolean;
  onChange: (v: boolean) => void;
  sinMayorista: Product[];
}) {
  return (
    <div
      style={{
        background: wholesale ? "rgb(var(--accent-rgb) / .1)" : "var(--cream-alt)",
        border: `1px solid ${wholesale ? "rgb(var(--accent-rgb) / .35)" : "rgb(var(--ink-rgb) / .1)"}`,
        borderRadius: 12,
        padding: "10px 12px",
      }}
    >
      <div
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}
      >
        <div style={{ fontSize: 12.5, minWidth: 0 }}>
          <span style={{ fontWeight: 700, color: wholesale ? "var(--terracotta)" : "var(--ink)" }}>
            {wholesale ? "Precios mayoristas" : "Precios de siempre"}
          </span>
          <HelpTip
            align="left"
            text="Los mayoristas (un café, un negocio) pagan la lista mayorista que pones en cada producto, dentro de Tienda › Productos. Al elegir un cliente que ya te compró al por mayor, esto se enciende solo."
          />
        </div>
        <button
          type="button"
          onClick={() => onChange(!wholesale)}
          className="btn"
          aria-pressed={wholesale}
          style={{
            flex: "none",
            padding: "7px 13px",
            fontSize: 12,
            fontWeight: 700,
            background: wholesale ? "var(--terracotta)" : "#fff",
            color: wholesale ? "#fff" : "rgb(var(--ink-rgb) / .7)",
            border: "1px solid var(--line-strong)",
          }}
        >
          <IconLabel name="store" size={13}>
            {wholesale ? "Mayorista" : "Poner mayorista"}
          </IconLabel>
        </button>
      </div>
      {wholesale && sinMayorista.length > 0 && (
        <div
          style={{
            marginTop: 7,
            fontSize: 11.5,
            lineHeight: 1.45,
            color: "var(--terracotta)",
            fontWeight: 600,
          }}
        >
          <IconLabel name="alert" size={12}>
            Sin precio mayorista, van al precio de siempre:{" "}
            {sinMayorista.map((p) => p.nameEs).join(", ")}. Se pone en Tienda › Productos.
          </IconLabel>
        </div>
      )}
    </div>
  );
}

export function NuevoPedidoForm({ onCreate, listCustomers, autoOpen, orders = [], showTrigger = true, onCreated, aiDraft }: { listCustomers?: () => Promise<CustomerMeta[]>; aiDraft?: WhatsappOrderDraft; showTrigger?: boolean; onCreated?: (id: string) => void; onCreate: (payload: Record<string, unknown>) => Promise<string | null>; autoOpen?: number; orders?: Order[] }) {
  const [open, setOpen] = useState(false);
  const { getToken } = useAuth();
  const store = useStoreConfig();
  // A precio mayorista, el catálogo entero se cuenta con la otra lista. No hay
  // una segunda aritmética: es el MISMO producto con otros precios, así que
  // los totales, los escalones y el resumen de abajo siguen siendo el mismo
  // código que en un pedido normal.
  const [wholesale, setWholesale] = useState(false);
  const { catalog, notice } = useOrderCatalog(open && wholesale);
  const activos = catalog.filter((p) => p.active !== false);
  const products = wholesale ? activos.map(wholesaleView) : activos;
  const sinMayorista = wholesale ? missingWholesale(activos) : [];
  const today = toDateInput(new Date());

  // The floating "＋" bumps `autoOpen` to land here with the form expanded.
  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);
  const [name, setName] = useState(aiDraft?.customerName || "");
  const [phone, setPhone] = useState(aiDraft?.customerPhone || "");
  const [email, setEmail] = useState("");

  // Existing-customer quick fill: typing a name, phone or email that matches a
  // known customer (from recent orders) offers to auto-complete the contact.
  const [custQ, setCustQ] = useState("");
  // Todo lo que ya sabemos de quien pidió antes: contacto, lista de precios y
  // dirección. Sale de los pedidos que esta pantalla ya tiene cargados, así que
  // no cuesta una consulta más. La lógica vive en clienteConocido.ts, aparte,
  // para poder probarla.
  const fichas = useMemo(() => fichasRapidas(orders), [orders]);
  const custMatches = useMemo(() => buscarFichas(fichas, custQ), [custQ, fichas]);
  const [autorrellenado, setAutorrellenado] = useState("");

  /**
   * Elegir a un cliente conocido trae TODO lo suyo, no sólo el nombre.
   *
   * Su lista de precios: si su último pedido fue mayorista, éste arranca
   * mayorista, y así la marca hay que ponerla una vez y no en cada pedido.
   *
   * Y su dirección, que es lo que de verdad se escribía una y otra vez. Viene
   * de la última vez que pidió a domicilio, aunque desde entonces haya venido a
   * recoger. Se rellena siempre, incluso si este pedido arranca como retiro:
   * así, si acaba siendo delivery, ya está puesta. Y se puede corregir a mano,
   * porque la gente se muda.
   */
  const [choice, setChoice] = useState(initialChoice);
  const [lookup, setLookup] = useState<{ loading?: boolean; error?: boolean; terms?: PaymentTerms | null }>({});
  const lookupId = useRef(0);
  function clearTerms() {
    lookupId.current++;
    setChoice(initialChoice);
    setLookup({});
  }
  function pickCustomer(c: FichaRapida) {
    clearTerms();
    if (listCustomers) {
      const id = lookupId.current;
      setLookup({ loading: true });
      void listCustomers().then(metas => {
        if (id === lookupId.current) setLookup({ terms: termsForContact(c, orders, metas) });
      }).catch(() => { if (id === lookupId.current) setLookup({ error: true }); });
    }
    setName(c.name);
    setPhone(c.phone);
    setEmail(c.email);
    setCustQ("");
    setWholesale(c.wholesale);
    setFulfillment(c.fulfillment);
    // Lo que se le cobró la última vez de envío: para un mayorista, el viaje a
    // su local cuesta lo mismo esta semana que la pasada.
    setEnvio(c.deliveryFeeCents !== null ? String(c.deliveryFeeCents / 100) : "");
    if (c.address) {
      setAddr({
        line1: c.address.line1 ?? "",
        line2: c.address.line2 ?? "",
        city: c.address.city ?? "",
        zip: c.address.zip ?? "",
        instructions: c.address.instructions ?? "",
      });
    }
    // Que se sepa que lo puso la aplicación y no tú: una dirección que aparece
    // sola sin decir de dónde salió es una dirección que nadie se cree.
    setAutorrellenado(c.address ? "Traído de su último pedido, dirección incluida." : "Traído de su último pedido.");
  }

  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries((aiDraft?.items || []).map(i => [i.productId, i.qty])));
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery" | "">(aiDraft ? aiDraft.fulfillment || "" : "pickup");
  const [addr, setAddr] = useState({ line1: "", line2: "", city: "New York", zip: "", instructions: "" });
  const [deliveryAreaException, setDeliveryAreaException] = useState(false);
  // El envío de un mayorista se escribe: depende de dónde esté. En dólares,
  // como se teclea; a centavos sólo al mandarlo.
  const [envio, setEnvio] = useState("");
  // El comprobante de Zelle, en espera. No se puede subir todavía: va a una
  // carpeta con el número del pedido, y el pedido aún no existe. Se sube en
  // cuanto se crea, justo abajo en submit().
  const [comprobante, setComprobante] = useState<File | null>(null);
  const { adjuntar } = useZelleProofAdmin();
  const [date, setDate] = useState(aiDraft ? aiDraft.date || "" : today);
  const [aiReviewed, setAiReviewed] = useState(false);
  const [timeSlot, setTimeSlot] = useState<TimeSlot | null>(null);
  const [paid, setPaid] = useState(false);
  const [method, setMethod] = useState("cash");
  const [notes, setNotes] = useState("");
  const [couponInput, setCouponInput] = useState("");
  const [couponQuote, setCouponQuote] = useState<{ code: string; signature: string; discountCents: number } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [weeklyPlan, setWeeklyPlan] = useState(false);
  const [weeks, setWeeks] = useState(4);
  const [received, setReceived] = useState("");
  const [planPaidAt, setPlanPaidAt] = useState(() => newYorkDateTime(Date.now()));
  const submitLock = useRef(false);
  const planAttempt = useRef<string | null>(null);

  const itemsCents = products.reduce((a, p) => a + lineTotalCents(p, qty[p.id] || 0), 0);
  // El envío que se va a cobrar. A un mayorista a domicilio, el que se escriba
  // —la tarifa plana de la casa es para el cliente del barrio, no para alguien
  // que puede estar en otro condado—. Vacío cuenta como cero, que es lo que se
  // ve en el total mientras se decide.
  const envioAMano = wholesale && fulfillment === "delivery";
  const envioCents = Math.max(0, Math.round((Number(envio.replace(",", ".")) || 0) * 100));
  const fee = fulfillment === "delivery" ? (envioAMano ? envioCents : store.deliveryFeeCents) : 0;
  const normalizedCoupon = normalizeCode(couponInput);
  const couponItems = products.filter(p => (qty[p.id] || 0) > 0).map(p => ({ productId: p.id, qty: qty[p.id] }));
  const couponSignature = JSON.stringify([normalizedCoupon, couponItems, itemsCents, fee, date, fulfillment, wholesale, weeklyPlan]);
  const couponSignatureRef = useRef(couponSignature);
  couponSignatureRef.current = couponSignature;
  const appliedCoupon = couponQuote?.signature === couponSignature && couponQuote.code === normalizedCoupon ? couponQuote : null;
  const couponReady = !normalizedCoupon || !!appliedCoupon;
  const total = Math.max(0, itemsCents + fee - (appliedCoupon?.discountCents ?? 0));
  const hasItems = itemsCents > 0;

  async function previewCoupon() {
    if (couponBusy || !normalizedCoupon) return;
    const signature = couponSignature;
    setCouponBusy(true);
    setCouponError("");
    setCouponQuote(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Tu sesión ha caducado. Vuelve a iniciar sesión.");
      const res = await fetch("/api/admin/manual-order/coupon-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ couponCode: normalizedCoupon, items: couponItems, fulfillment, date, wholesale, prepaid: weeklyPlan }),
        cache: "no-store",
      });
      const data = await res.json();
      if (couponSignatureRef.current !== signature) return;
      if (!res.ok || data.valid !== true || !Number.isSafeInteger(data.discountCents)) {
        setCouponError(data.reason || data.error || "Este cupón no aplica al pedido.");
        return;
      }
      if (data.totalCents !== itemsCents + fee - data.discountCents) {
        setCouponError("El total cambió. Actualiza el pedido y vuelve a aplicar el código.");
        return;
      }
      setCouponQuote({ code: normalizedCoupon, signature, discountCents: data.discountCents });
    } catch (error) {
      if (couponSignatureRef.current === signature) setCouponError(error instanceof Error ? error.message : "No pudimos verificar el cupón.");
    } finally { setCouponBusy(false); }
  }

  function changeCoupon(raw: string) {
    const code = raw.toUpperCase();
    setCouponInput(code);
    setCouponQuote(null);
    setCouponError("");
    if (isThanksgivingCode(code)) {
      // Thanksgiving's date is fixed, but pickup is a valid admin choice.
      setDate(THANKSGIVING_DELIVERY_DATE);
    }
  }


  function reset() {
    clearTerms();
    setDeliveryAreaException(false);
    setWeeklyPlan(false); setWeeks(4); setReceived(""); setPlanPaidAt(newYorkDateTime(Date.now())); planAttempt.current = null;
    setName(""); setPhone(""); setEmail(""); setQty({}); setFulfillment("pickup");
    setAddr({ line1: "", line2: "", city: "New York", zip: "", instructions: "" });
    setDate(today); setTimeSlot(null); setPaid(false); setMethod("cash"); setNotes(""); setCouponInput(""); setCouponQuote(null); setCouponError(""); setWholesale(false); setAutorrellenado(""); setEnvio(""); setComprobante(null);
  }

  const atCredit = wholesale && !paid && !weeklyPlan;
  const paymentAgreement = atCredit ? resolveChoice(choice, lookup.terms) : null;

  async function submit() {
    if (submitLock.current || notice) return;
    if (atCredit && lookup.loading) { setMsg("Espera a que se cargue el plazo del cliente."); return; }
    if (paymentAgreement !== null && !agreement(paymentAgreement, date, nyDay())) {
      setMsg("Completa el vencimiento o selecciona «Sin fecha acordada»."); return;
    }
    setMsg("");
    if (aiDraft && (!aiReviewed || !validLedgerDate(date) || !fulfillment || paid || weeklyPlan)) { setMsg("Revisa fecha y modalidad, y confirma la revisión. Este borrador se crea pendiente de pago."); return; }
    if (!name.trim()) { setMsg("Falta el nombre."); return; }
    if (!hasItems) { setMsg("Agrega al menos un producto."); return; }
    if (couponBusy || !couponReady) { setMsg("Comprueba el código promocional con «Aplicar» antes de crear el pedido."); return; }
    if (fulfillment === "delivery" && (!addr.line1.trim() || !addr.city.trim() || !addr.zip.trim())) {
      setMsg("Para delivery: calle, ciudad y código postal."); return;
    }
    const receivedCents = /^\d+(?:[.,]\d{1,2})?$/.test(received.trim()) ? Math.round(Number(received.replace(",", ".")) * 100) : NaN;
    const collectedAt = parseNewYorkDateTime(planPaidAt);
    if (weeklyPlan) {
      try { fourWeeklyDates(date, weeks); } catch (error) { setMsg((error as Error).message); return; }
      const error = prepaidAmountError(receivedCents, total, weeks);
      if (error) { setMsg(error); return; }
      if (!paid) { setMsg("Confirma que recibiste el pago completo de las entregas seleccionadas."); return; }
      if (!validPaymentDate(collectedAt)) { setMsg("Revisa la fecha del cobro recibido."); return; }
      planAttempt.current ||= crypto.randomUUID();
    }
    submitLock.current = true;
    setBusy(true);
    try {
      const nuevoId = await onCreate({
        ...(aiDraft ? { aiDraftId: aiDraft.id, aiReviewed } : {}),
        customerName: name.trim(),
        customerPhone: phone.trim() || null,
        customerEmail: email.trim() || null,
        items: products.filter((p) => (qty[p.id] || 0) > 0).map((p) => ({ productId: p.id, qty: qty[p.id] })),
        fulfillment,
        date,
        timeSlot: fulfillment === "delivery" ? "morning" : timeSlot,
        address: fulfillment === "delivery" ? addr : null,
        deliveryAreaException: fulfillment === "delivery" && deliveryAreaException,
        paid,
        paymentMethod: method,
        wholesale,
        ...(paymentAgreement !== null ? { paymentAgreement } : {}),
        ...(wholesale ? { expectedItemsCents: itemsCents } : {}),
        ...(appliedCoupon ? { couponCode: appliedCoupon.code } : {}),
        ...(envioAMano ? { deliveryFeeCents: envioCents } : {}),
        notes: notes.trim() || null,
        ...(weeklyPlan ? { prepaid: { deliveries: weeks, requestId: planAttempt.current, amountCents: receivedCents, paidAt: collectedAt } } : {}),
      });
      if (!nuevoId) {
        setMsg("No se pudo crear. Prueba de nuevo.");
        return;
      }
      // El comprobante, ya con el pedido creado. Si falla la subida el pedido
      // NO se deshace: ya está cargado y es lo que importa. Se avisa para que
      // se pueda reintentar desde la tarjeta del pedido.
      if (comprobante && method === "zelle") {
        try {
          await adjuntar(nuevoId, comprobante);
        } catch (e) {
          setMsg(`${weeklyPlan ? `Las ${weeks} entregas están creadas` : "Pedido creado"}, pero el comprobante no subió. No vuelvas a crearlas; abre el primer pedido para adjuntarlo: ${(e as Error).message}`);
          reset();
          return;
        }
      }
      setMsg(weeklyPlan ? `✓ ${weeks} entregas creadas y pagadas · sin propina` : "✓ Pedido creado");
      reset();
      setTimeout(() => { setMsg(""); setOpen(false); onCreated?.(nuevoId); }, 1200);
    } catch (error) {
      setMsg(error instanceof Error ? error.message : "No se pudo confirmar el resultado. Reintenta sin cambiar los datos.");
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }

  /**
   * El formulario vive en un pop-up y no desplegado dentro de la pestaña.
   *
   * Desplegado empujaba la lista de pedidos hacia abajo, así que cargar uno
   * nuevo te hacía perder de vista los que ya tenías; y en un teléfono el botón
   * de crear quedaba a un scroll largo del primer campo. Dentro del Sheet, el
   * formulario ocupa la pantalla, el botón de crear vive fijo en la barra de
   * abajo y al cerrar la lista sigue donde estaba.
   */
  return (
    <>
      {showTrigger && <><ShareOrderLink />
      <button onClick={() => setOpen(true)} className="btn btn-terracotta" style={{ flex: "none", padding: 13, fontSize: 14 }}>
        <IconLabel name="plus" size={15}>Pedido manual (IG / boca)</IconLabel>
      </button></>}

      <Sheet
        open={open}
        onClose={() => { if (!submitLock.current) setOpen(false); }}
        title="Pedido manual"
        subtitle="Los que llegan por fuera de la app: Instagram, WhatsApp, boca a boca."
        footer={
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 700, fontSize: 15 }}>
              <span>{weeklyPlan ? `Total · ${Number.isInteger(weeks) ? weeks : "—"} entregas` : "Total"}{fee > 0 ? " (con envío)" : ""}</span>
              <span style={{ color: "var(--terracotta)" }}>{notice ? "—" : fmtCents(total * (weeklyPlan ? (Number.isInteger(weeks) ? weeks : 0) : 1))}</span>
            </div>
            {appliedCoupon && <div role="status" style={{ fontSize: 12, display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8 }}>
              <span>{appliedCoupon.code} · Descuento −{fmtCents(appliedCoupon.discountCents)}</span>
              <strong>{fmtCents(itemsCents)} + {fmtCents(fee)} envío − {fmtCents(appliedCoupon.discountCents)}</strong>
            </div>}
            {normalizedCoupon && !appliedCoupon && <small role="status" style={{ color: "var(--terracotta)" }}>Cupón pendiente de validar: no se puede crear el pedido hasta aplicarlo.</small>}
            {msg && <div style={{ fontSize: 13, color: msg.startsWith("✓") ? "#2e7d32" : "var(--terracotta)", fontWeight: 700 }}>{msg}</div>}
            <div style={{ display: "flex", gap: 8 }}>
              <button disabled={busy} onClick={() => setOpen(false)} className="btn" style={{ flex: 1, padding: 13, fontSize: 13, background: "#fff", border: "1px solid var(--line-strong)", color: "var(--text-faint)", fontWeight: 700 }}>
                Cancelar
              </button>
              <button onClick={submit} className="btn btn-terracotta" disabled={busy || couponBusy || !couponReady || !name.trim() || !hasItems || (!!aiDraft && (!aiReviewed || !validLedgerDate(date) || !fulfillment || paid || weeklyPlan))} style={{ flex: 2, padding: 13, fontSize: 14, opacity: busy || !name.trim() || !hasItems ? 0.5 : 1 }}>
                {busy ? "Creando…" : weeklyPlan ? `Crear ${Number.isInteger(weeks) ? weeks : "—"} entregas pagadas` : "Crear pedido"}
              </button>
            </div>
          </div>
        }
      >
    {aiDraft && <div style={{ padding: 12, border: "1px solid var(--line-strong)", borderRadius: 12, marginBottom: 12 }}>
      <strong>Borrador de WhatsApp · revisa antes de crear</strong>
      <blockquote style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: "12px 0" }}>{aiDraft.original}</blockquote>
      {aiDraft.warnings.map(w => <p key={w}>{w}</p>)}
      <p>Introduce la dirección si es delivery. Se crea pendiente de pago; registra el cobro aparte cuando esté verificado.</p>
      <label style={{ display: "flex", gap: 10, padding: "12px 0" }}><input type="checkbox" checked={aiReviewed} disabled={busy} onChange={e => setAiReviewed(e.target.checked)} />Revisé productos, cantidades, dirección, modalidad y fecha acordada con el cliente, y comprobé que no existe ya este pedido.</label>
    </div>}
    <fieldset disabled={busy} style={{ display: "flex", flexDirection: "column", gap: 11, border: 0, padding: 0, margin: 0, minWidth: 0 }}>

      <input className="field" value={name} onChange={(e) => { setName(e.target.value); clearTerms(); setCustQ(e.target.value); setAutorrellenado(""); }} placeholder="Nombre del cliente *" />
      {/* type="tel" saca el teclado numérico en el móvil, y formatPhoneInput
          pone los paréntesis solo — pero deja en paz un @usuario de Instagram,
          que en este campo es un contacto tan válido como un número. */}
      <input
        className="field"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        value={phone}
        onChange={(e) => { const v = formatPhoneInput(e.target.value); setPhone(v); clearTerms(); setCustQ(v); setAutorrellenado(""); }}
        placeholder="Teléfono / @IG (opcional)"
      />
      <input className="field" type="email" value={email} onChange={(e) => { setEmail(e.target.value); clearTerms(); setCustQ(e.target.value); setAutorrellenado(""); }} placeholder="Email (opcional — recibe avisos)" />
      {custMatches.length > 0 && (
        <div className="card" style={{ padding: "6px 0", border: "1px solid rgb(var(--accent-rgb) / .3)" }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--terracotta)", padding: "3px 12px 5px" }}>
            ¿Cliente existente?
          </div>
          {custMatches.map((c, i) => (
            <button
              key={`${c.email || c.phone || c.name}-${i}`}
              onClick={() => pickCustomer(c)}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 12px", fontSize: 12.5, background: "transparent", border: 0, borderTop: "1px solid rgb(var(--ink-rgb) / .06)", cursor: "pointer" }}
            >
              <span style={{ fontWeight: 700 }}>{c.name || "—"}</span>
              <span style={{ color: "var(--text-faint)" }}>
                {c.email ? ` · ${c.email}` : ""}{c.phone ? ` · ${formatPhoneDisplay(c.phone)}` : ""}
              </span>
              {/* La dirección, a la vista antes de tocar: es lo que más se
                  agradece que se rellene solo y lo que peor sienta si se
                  rellena mal. */}
              {c.address && (
                <span style={{ display: "block", marginTop: 2, fontSize: 11.5, color: "var(--terracotta)", fontWeight: 600 }}>
                  <IconLabel name="pin" size={11}>{direccionCorta(c.address)}</IconLabel>
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {autorrellenado && (
        <div style={{ fontSize: 12, color: "var(--terracotta)", fontWeight: 600, marginTop: -3 }}>
          <IconLabel name="check" size={12}>{autorrellenado}</IconLabel>
        </div>
      )}

      {/* La lista de precios de ESTE pedido. Va arriba de los productos y no
          escondida abajo porque cambia todos los números que hay debajo: verla
          después de haber cargado el pedido es verla tarde. */}
      <ListaDePrecios wholesale={wholesale} onChange={setWholesale} sinMayorista={sinMayorista} />
      {notice}

      <SectionLabel>Productos</SectionLabel>
      {products.map((p) => (
        <div key={p.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ fontSize: 13.5, flex: 1, minWidth: 0 }}>{p.emoji} {p.nameEs} <span style={{ color: "var(--text-faint)", fontSize: 12 }}>· {wholesale ? wholesaleLabel(p) : fmtCents(p.priceCents)}</span></div>
          {/* Tocando el número sale el teclado: treinta docenas son treinta
              toques con los botones, y eso en un pedido mayorista es absurdo. */}
          <QtyStepper
            qty={qty[p.id] || 0}
            onChange={(n) => { setQty((q) => ({ ...q, [p.id]: n })); }}
            step={smallestStep(p)}
            snap={(n) => snapQtyAdmin(p, n)}
            stepDown={(q, st) => snapQtyAdmin(p, Math.max(0, q - st))}
            name={p.nameEs}
          />
        </div>
      ))}

      <div style={{ display: "flex", gap: 8 }}>
        {(["pickup", "delivery"] as const).map((f) => (
          <button key={f} onClick={() => setFulfillment(f)} className="btn" style={{ flex: 1, padding: 10, fontSize: 12.5, fontWeight: 700, background: fulfillment === f ? "var(--ink)" : "#fff", color: fulfillment === f ? "var(--cream)" : "rgb(var(--ink-rgb) / .7)", border: "1px solid var(--line-strong)" }}>
            <IconLabel name={f === "pickup" ? "pin" : "truck"} size={14}>{f === "pickup" ? "Pickup" : "Delivery"}</IconLabel>
          </button>
        ))}
      </div>

      <TimeSlotPicker value={timeSlot} onChange={setTimeSlot} confirmed deliverySchedule={fulfillment === "delivery" ? store : undefined} />
      {deliveryDateWarning(date, fulfillment, store) && <p role="status" style={{ fontSize: 12, color: "var(--terracotta)" }}>Fuera del calendario habitual. Al crear el pedido quedará acordado como una excepción de reparto para este cliente.</p>}

      {fulfillment === "delivery" && (
        <>
          {/* Los mismos campos de antes, más el autocompletado de Google y el
              veredicto antes de guardar. Es el sitio donde se cargan los
              pedidos que dictó alguien por teléfono, y era el único donde la
              dirección no pasaba por ningún lado. */}
          <DireccionAdmin addr={addr} setAddr={setAddr} />
          <DeliveryAreaException checked={deliveryAreaException} onChange={setDeliveryAreaException} />

          {/* A un mayorista el envío se le pone a mano: la tarifa plana de la
              casa es para el cliente del barrio, y un mayorista puede estar a
              diez cuadras o en otro condado. */}
          {envioAMano ? (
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
              <HelpTip align="right" text="El envío de un mayorista depende de dónde esté, así que lo pones tú. Si eliges un cliente que ya pidió antes, viene puesto lo que le cobraste la última vez. Déjalo en 0 si no le cobras el viaje." />
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "var(--text-faint)" }}>
              Envío: {fmtCents(store.deliveryFeeCents)} (la tarifa de la casa)
            </div>
          )}
        </>
      )}

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-faint)" }}>Fecha</span>
        <input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} style={{ flex: 1 }} />
      </div>
      <p style={{ margin: 0, fontSize: 13, color: "var(--text-faint)" }}>
        Los pedidos web requieren 24 horas de anticipación. Al crear este pedido manual puedes acordar una fecha con menos anticipación.
      </p>

      <div className="card" style={{ padding: 13, border: "1px solid var(--line-strong)", display: "grid", gap: 8 }}>
        <label htmlFor="manual-coupon-code" style={{ fontSize: 13, fontWeight: 700 }}>Código promocional (opcional)</label>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <input id="manual-coupon-code" className="field" autoCapitalize="characters" maxLength={40}
            placeholder="Ej. THANKSNOT35" value={couponInput} style={{ flex: "1 1 150px", minWidth: 0 }}
            onChange={e => changeCoupon(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void previewCoupon(); } }} />
          <button type="button" className="btn btn-terracotta" disabled={busy || couponBusy || !normalizedCoupon || !hasItems || !!appliedCoupon}
            onClick={() => void previewCoupon()} style={{ minHeight: 44 }}>
            {couponBusy ? "Comprobando…" : appliedCoupon ? "✓ Aplicado" : "Aplicar"}
          </button>
          {normalizedCoupon && <button className="btn" type="button" disabled={busy || couponBusy} onClick={() => changeCoupon("")}>Quitar</button>}
        </div>
        {isThanksgivingCode(couponInput) && <small role="status" style={{ fontWeight: 600 }}>
          Thanksgiving · 26 de noviembre: pickup sin cargo de envío o delivery con la tarifa habitual. Elige la modalidad arriba.
        </small>}
        {appliedCoupon ? <p role="status" style={{ color: "var(--terracotta)", fontSize: 12, margin: 0 }}>
          ✓ {appliedCoupon.code} aplicado: −{fmtCents(appliedCoupon.discountCents)}. Total con envío: {fmtCents(total)}.
        </p> : couponError ? <p role="alert" style={{ color: "var(--terracotta)", fontSize: 12, margin: 0 }}>{couponError}</p>
          : normalizedCoupon ? <small>Si cambias cantidades, modalidad o fecha, vuelve a aplicar el código.</small>
          : <small>Valida el código antes de guardar. Los cupones de bienvenida y referidos se aplican desde la cuenta del cliente.</small>}
      </div>

      {!aiDraft && <PrepaidPlanFields weeks={weeks} onWeeks={value => { setWeeks(value); setPaid(false); }} active={weeklyPlan} onToggle={value => { setWeeklyPlan(value); setPaid(false); if (value && !["cash", "zelle"].includes(method)) setMethod("zelle"); }} date={date} total={total} amount={received} onAmount={setReceived} paidAt={planPaidAt} onPaidAt={setPlanPaidAt} />}

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button disabled={!!aiDraft} onClick={() => setPaid((v) => !v)} className="btn" style={{ padding: "10px 14px", fontSize: 12.5, fontWeight: 700, background: paid ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .1)", color: paid ? "#fff" : "var(--text-faint)" }}>
          {paid ? method === "zelle" ? "Ingreso visto en el banco" : "✓ Cobrado" : "A cobrar"}
        </button>
        <select className="field" value={method} onChange={(e) => setMethod(e.target.value)} style={{ flex: 1 }}>
          {MANUAL_PAY.filter(m => !weeklyPlan || ["cash", "zelle"].includes(m.v)).map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
        </select>
        <HelpTip align="right" text="Marca “✓ Cobrado” solo si ya te pagaron. Si no, déjalo en “A cobrar” y lo cobras después. El método (efectivo/Zelle/tarjeta/otro) es cómo te pagaron o van a pagar." />
      </div>

      {/* El comprobante del Zelle, aquí y no después: quien carga un pedido de
          Instagram tiene la captura delante en ese momento. Si se deja para
          luego, la prueba de que te pagaron se queda en un chat. */}
      {atCredit && <DueChoice terms={lookup.terms} choice={choice} change={setChoice} delivery={date} loading={!!lookup.loading} error={!!lookup.error} />}
      {method === "zelle" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <p style={{ fontSize: 12.5, margin: 0 }}>Adjuntar una captura no confirma el pago. Marca el ingreso sólo después de verlo en tu banco.</p>
          <label
            className="btn"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              minHeight: 44,
              padding: "11px 14px",
              fontSize: 13,
              fontWeight: 700,
              background: "#fff",
              border: "1px solid var(--line-strong)",
              color: comprobante ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .7)",
              cursor: "pointer",
            }}
          >
            <input
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => setComprobante(e.target.files?.[0] ?? null)}
            />
            <IconLabel name={comprobante ? "check" : "paperclip"} size={15}>
              {comprobante ? comprobante.name.slice(0, 28) : "Adjuntar comprobante del Zelle"}
            </IconLabel>
          </label>
          {comprobante && (
            <button
              type="button"
              onClick={() => setComprobante(null)}
              style={{ background: "none", border: 0, padding: "6px 0", fontSize: 12, color: "var(--text-faint)", textAlign: "left", cursor: "pointer" }}
            >
              Quitar el comprobante
            </button>
          )}
        </div>
      )}

      <input className="field" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Nota (ej. pedido por IG @...)" />

    </fieldset>
      </Sheet>
    </>
  );
}

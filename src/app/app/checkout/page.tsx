"use client";
import GuestPromotionVerification from "@/components/portal/GuestPromotionVerification";
import { setShoppingStep } from "@/lib/shoppingStep";
import { contactErrors, ContactValidationError, type ContactField } from "@/lib/checkoutContact";
import { checkoutAddressCopy, checkoutAddressIssue, checkoutAddressKey, type CheckoutAddressIssue } from "@/lib/checkoutGuidance";
import { customerErrorMessage } from "@/lib/i18n/customerError";

import "./quick-order.css";

import SmsConsent from "@/components/portal/SmsConsent";
import CartReminder from "@/components/portal/CartReminder";
import WhatsappConsent from "@/components/portal/WhatsappConsent";
import { WHATSAPP_CONSENT_VERSION } from "@/lib/whatsappConsent";
import { normalizeWhatsappPhone } from "@/lib/whatsappWorkspace";
import { normalizeSmsPhone, SMS_CONSENT_VERSION } from "@/lib/smsConsent";
import QuickOrderProducts from "@/components/portal/QuickOrderProducts";
import { FulfillmentInfo } from "@/components/OrderInformation";
import TimeSlotPicker from '@/components/TimeSlotPicker';
import { deliveryDateWarning, deliveryDaysLabel, deliveryWindowLabel, isDeliveryDate, isServiceDateValid, minServiceDate, serviceDateWarning, serviceLeadTimeLabel } from '@/lib/serviceSchedule';
import DeliveryAvailability from '@/components/DeliveryAvailability';
import { DeliveryOrderDeadline, DeliveryServiceNotice } from '@/components/DeliveryPlan';
import { deliveryCoverageLabel, type DeliveryAvailabilityResult } from '@/lib/deliveryArea';
import { readStoredDeliveryAddress, clearStoredDeliveryAddress } from '@/lib/deliveryAddressSession';
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useCart } from "@/context/CartContext";
import { funnelHeaders } from "@/lib/funnelClient";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import { fmtCents, fmtQtyUnit } from "@/lib/format";
import { useAgenda, avisoDeFecha, primerosLibres } from "@/components/useAgenda";
import { deliveryMinimumMissing, deliveryMinimumMessage, MIN_DELIVERY_MEDIALUNAS } from "@/lib/deliveryMinimum";
import { halfDozenRuleOk, soloHalfOk } from "@/lib/catalog";
import { useStoreConfig } from "@/components/useStoreConfig";
import { usePickupDateLimit } from "@/components/usePickupDateLimit";
import type { CouponType, DeliveryAddress, Order } from "@/lib/types";
import { discountFor, normalizeCode } from "@/lib/coupon";
import { EMPTY_ADDR, type AddrState } from "@/components/portal/DeliveryFields";
import Icon, { IconLabel } from "@/components/ui/Icon";
import { ZelleProof } from "@/components/portal/checkout/ZelleProof";
import { FulfillmentButton, PaymentRow } from "@/components/portal/checkout/CheckoutChoices";
import { checkoutRequestId, clearCheckoutAttempt, hasRecoverableCheckoutAttempt, markCheckoutAttemptSent, recoverableCheckoutRequestId, rememberedSentPickupDate } from "@/lib/checkoutAttempt";
import { checkoutCartIdentity, consumeCheckoutOrder, rememberCheckoutOrder } from "@/lib/checkoutCart";
import { checkoutResumeTarget, rememberCheckoutLocation } from "@/lib/checkoutResume";
import PromotionLinkNotice from "@/components/PromotionLinkNotice";
import { isThanksgivingCode, isThanksgivingBasket, thanksgivingPresetAvailable, THANKSGIVING_PRESET, THANKSGIVING_DELIVERY_DATE } from "@/lib/thanksgivingCheckout";
import { couponFailureCopy } from "@/lib/couponFeedback";
import { selectPromotionLink, clearPromotionLink, getPromotionLink, usePromotionLink } from "@/lib/promotionLinkClient";
import { useLinkedPromotionCheckout } from "@/components/portal/useLinkedPromotionCheckout";

/** Map a stored delivery address to the editable checkout field state. */
function addrFromDelivery(a: DeliveryAddress): AddrState {
  return {
    line1: a.line1 || "",
    line2: a.line2 || "",
    city: a.city || "New York",
    zip: a.zip || "",
    instructions: a.instructions || "",
    lat: a.lat ?? null,
    lng: a.lng ?? null,
  };
}

// Stripe SDK (~heavy) loads only when the customer reaches the card step.
const StripePayment = dynamic(() => import("@/components/portal/StripePayment"), {
  ssr: false,
  loading: () => <div className="skeleton" style={{ height: 180, borderRadius: 14 }} />,
});

/**
 * Los dos pagos que se ofrecen: tarjeta (Stripe) y Zelle.
 *
 * Apple Pay / Google Pay se ofrecen dentro del paso Stripe cuando el dispositivo
 * es compatible, reutilizando el mismo PaymentIntent y las reglas de tarjeta.
 * Los métodos históricos "apple" y "google" siguen siendo legibles en el panel.
 */
type Payment = "card" | "zelle";

function pendingOrderId(value: unknown): string | null {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : null;
}

export default function CheckoutPage() {
  const router = useRouter();
  const checkedResume = useRef(false);
  useEffect(() => {
    if (checkedResume.current) return;
    checkedResume.current = true;
    const target = checkoutResumeTarget(window.location.search);
    if (target) router.replace(target);
  }, [router]);
  const zelleOnly = usePathname() === "/app/order";
  const formPane = useRef<HTMLDivElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const [showFieldErrors, setShowFieldErrors] = useState(false);
  const { lines, totalCents, hasItems, hydrated: cartHydrated, setCart, clear, catalog, preferredDate, setPreferredDate, fulfillment, setFulfillment, timeSlot, setTimeSlot } = useCart();
  const currentCart = useRef({ lines, clear });
  currentCart.current = { lines, clear };
  const clearOrderedCart = (orderId: string) => {
    const latest = currentCart.current;
    if (consumeCheckoutOrder(orderId, latest.lines, latest.lines)) { latest.clear(); clearStoredDeliveryAddress(); }
  };
  // A cart built in the shop has already completed the products step.
  const [quickStep, setQuickStep] = useState(() => !zelleOnly && hasItems ? 1 : 0);
  // A direct link opens this real form, including optional consent, without a cart or account.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("step") === "details" || window.location.hash === "#sms-consent") setQuickStep(1);
  }, []);
  const submitting = useRef(false);
  const [orderAttempt, setOrderAttempt] = useState<{ payload: string; requestId: string; recoverable: boolean } | null>(null);
  const [hasStoredAttempt, setHasStoredAttempt] = useState(false);
  useEffect(() => { setHasStoredAttempt(hasRecoverableCheckoutAttempt()); }, [orderAttempt]);
  const { getToken, user, profile, isGuest, beginGuest, loading: authLoading } = useAuth();
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const { locale, t } = useI18n();
  const store = useStoreConfig();
  const promotion = usePromotionLink();
  useEffect(() => { if (profile?.guest) { setGuestName(v => v || profile.name); setGuestEmail(v => v || profile.guestContactEmail || ""); } }, [profile]);

  // Localized product name for the order summary (falls back to the cart's Spanish name).
  const nameFor = (productId: string, fallback: string) => {
    if (locale !== "en") return fallback;
    const p = catalog.find((c) => c.id === productId);
    return p?.nameEn || fallback;
  };

  const { minDate, now: dateNow, refresh: refreshDateLimit } = usePickupDateLimit(fulfillment, store);
  // The date already shown in the form stays selected if its cutoff passes.
  const [initialPickupDate, setInitialPickupDate] = useState(minDate);
  useEffect(() => {
    const remembered = rememberedSentPickupDate();
    if (remembered) setInitialPickupDate(remembered);
  }, []);
  // Keep an explicitly cleared/incomplete date empty instead of restoring an old date.
  const [dateEdited, setDateEdited] = useState(false);
  const pickupDate = dateEdited ? preferredDate : preferredDate || initialPickupDate;
  const setPickupDate = (date: string) => { setDateEdited(true); setPreferredDate(date); setError(""); };
  const [selectedPayment, setPayment] = useState<Payment>("zelle");
  const payment: Payment = zelleOnly ? "zelle" : selectedPayment;
  const [notes, setNotes] = useState("");

  // Delivery details
  const [addr, setAddr] = useState<AddrState>(EMPTY_ADDR);
  const [coverage, setCoverage] = useState<{ key: string; result: DeliveryAvailabilityResult } | null>(null);
  const [addressIssue, setAddressIssue] = useState<CheckoutAddressIssue | null>(null);
  const addressKey = checkoutAddressKey(addr);
  const addressProblem = fulfillment === "delivery" && addressIssue?.addressKey === addressKey
    ? checkoutAddressCopy(addressIssue.kind, locale, store) : null;
  const [serverContactIssue, setServerContactIssue] = useState<{ field: ContactField; value: string } | null>(null);
  const [phone, setPhone] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [whatsappConsent, setWhatsappConsent] = useState(false);
  useEffect(() => { setSmsConsent(false); setWhatsappConsent(false); }, [locale]);
  const [saveAddr, setSaveAddr] = useState(true);
  const editedDelivery = useRef({ address: false, phone: false });
  const checkedDeliverySession = useRef(false);
  const markAddressEdited = () => {
    editedDelivery.current.address = true;
  };
  useEffect(() => {
    if (authLoading || checkedDeliverySession.current) return;
    checkedDeliverySession.current = true;
    if (user || editedDelivery.current.address) return;
    const stored = readStoredDeliveryAddress();
    if (!stored) return;
    editedDelivery.current.address = true;
    setAddr(current => current.line1 ? current : { ...current, ...stored });
  }, [authLoading, user]);
  const changePhone = (value: string) => {
    editedDelivery.current.phone = true;
    if (normalizeSmsPhone(value) !== normalizeSmsPhone(phone)) setSmsConsent(false);
    if (normalizeWhatsappPhone(value) !== normalizeWhatsappPhone(phone)) setWhatsappConsent(false);
    setPhone(value);
  };

  // Discount coupon. A preview belongs to this cart AND this account.
  const [couponInput, setCouponInput] = useState("");
  const thanksgivingSelected = isThanksgivingCode(couponInput);
  const thanksgivingBasketReady = isThanksgivingBasket(lines);
  const thanksgivingPresetReady = thanksgivingPresetAvailable(catalog);
  // A selected holiday offer chooses the single eligible date automatically.
  // Existing baskets are NEVER replaced without an explicit action.
  const preparedThanksgiving = useRef(false);
  useEffect(() => {
    if (!thanksgivingSelected || !cartHydrated) {
      if (!thanksgivingSelected) preparedThanksgiving.current = false;
      return;
    }
    if (fulfillment !== "delivery") setFulfillment("delivery");
    if (pickupDate !== THANKSGIVING_DELIVERY_DATE || !dateEdited) {
      setDateEdited(true);
      setPreferredDate(THANKSGIVING_DELIVERY_DATE);
    }
    if (!preparedThanksgiving.current) {
      preparedThanksgiving.current = true;
      if (!hasItems && thanksgivingPresetReady) setCart({ ...THANKSGIVING_PRESET });
      if (timeSlot !== null) setTimeSlot(null);
      if (!zelleOnly) setQuickStep(1);
    }
  }, [thanksgivingSelected, cartHydrated, fulfillment, pickupDate, dateEdited, hasItems, thanksgivingPresetReady, setFulfillment, setPreferredDate, setCart, setTimeSlot, timeSlot, zelleOnly]);
  const [coupon, setCoupon] = useState<{ code: string; type: CouponType; value: number; cartKey: string; ownerKey: string; discountCents?: number; gifts?: import("@/lib/types").OrderItem[]; giftsFirstPurchaseOnly?: boolean } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState("");
  const [pendingCouponOrder, setPendingCouponOrder] = useState<{ orderId: string; userId: string; code: string } | null>(null);
  const couponUserId = user?.uid ?? null;
  const [needsCouponAccount, setNeedsCouponAccount] = useState(false);
  const [needsGuestVerification, setNeedsGuestVerification] = useState(false);
  const applyCouponRef = useRef<() => Promise<void>>(async () => {});
  const couponOwnerKey = `${couponUserId ?? "guest"}:${user?.emailVerified === true ? "verified" : "unverified"}:${!user || isGuest ? guestEmail.trim().toLowerCase() : ""}`;
  const latestCouponOwner = useRef({ userId: couponUserId, ownerKey: couponOwnerKey, code: couponInput.trim() });
  latestCouponOwner.current = { userId: couponUserId, ownerKey: couponOwnerKey, code: couponInput.trim() };
  const pendingCouponOrderId = pendingCouponOrder?.userId === couponUserId && pendingCouponOrder?.code === couponInput.trim()
    ? pendingCouponOrder.orderId : null;

  // A late profile/history response may fill untouched fields only for the
  // current account. Even deliberately clearing a field counts as an edit.
  const deliveryOwner = user?.uid ?? null;
  const currentDeliveryOwner = useRef(deliveryOwner);
  currentDeliveryOwner.current = deliveryOwner;
  const seeded = useRef({ userId: deliveryOwner, complete: false });
  const profileOwner = profile?.uid;
  const profileAddress = profile?.address;
  const profilePhone = profile?.phone;
  useEffect(() => {
    if (seeded.current.userId !== deliveryOwner) {
      if (seeded.current.userId !== null) clearStoredDeliveryAddress();
      seeded.current = { userId: deliveryOwner, complete: false };
      // Never carry another account's automatic values into this checkout.
      if (!editedDelivery.current.address) setAddr(EMPTY_ADDR);
      if (!editedDelivery.current.phone) setPhone("");
    }
    if (!deliveryOwner || profileOwner !== deliveryOwner || seeded.current.complete) return;
    let cancelled = false;
    const current = () => !cancelled && currentDeliveryOwner.current === deliveryOwner;
    const fillPhone = (value: string | null | undefined) => {
      if (current() && !editedDelivery.current.phone && value) setPhone(p => p || value);
    };
    fillPhone(profilePhone);
    if (profileAddress?.line1) {
      if (!editedDelivery.current.address) setAddr(addrFromDelivery(profileAddress));
      seeded.current.complete = true;
      return;
    }
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, "orders"), where("userId", "==", deliveryOwner)));
        if (!current()) return;
        const deliveries: Order[] = [];
        snap.forEach((d) => {
          const o = { id: d.id, ...(d.data() as Omit<Order, "id">) };
          if (o.fulfillment === "delivery" && o.address?.line1) deliveries.push(o);
        });
        const latest = deliveries.sort((a, b) => b.createdAt - a.createdAt)[0];
        if (latest?.address) {
          if (!editedDelivery.current.address) setAddr(addrFromDelivery(latest.address));
          fillPhone(latest.customerPhone);
        }
        seeded.current.complete = true;
      } catch {
        // best-effort prefill; ignore
      }
    })();
    return () => { cancelled = true; };
  }, [deliveryOwner, profileOwner, profileAddress, profilePhone]);

  const [phase, setPhase] = useState<"form" | "pay" | "zelle">("form");
  useEffect(() => {
    setShoppingStep(phase === "form" ? (quickStep === 0 ? "cart" : "details") : "payment");
    return () => setShoppingStep("details");
  }, [phase, quickStep]);
  const [order, setOrder] = useState<{ orderId: string; orderNum: string; clientSecret: string | null; totalCents: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    formPane.current?.scrollTo?.({ top: 0 });
    stepHeading.current?.focus({ preventScroll: true });
  }, [quickStep, phase, zelleOnly]);

  const dateOk = isServiceDateValid(pickupDate, fulfillment, store, dateNow);
  const invalidContact = contactErrors({ name: guestName, email: guestEmail, phone }, !user || isGuest);
  const contactValue = { name: guestName, email: guestEmail, phone };
  const contactProblem = serverContactIssue && contactValue[serverContactIssue.field] === serverContactIssue.value ? serverContactIssue.field : null;
  useEffect(() => {
    if (!serverContactIssue || !contactProblem) return;
    const input = formPane.current?.querySelector<HTMLInputElement>(`[data-checkout-field="${contactProblem}"]`);
    input?.focus({ preventScroll: true });
    input?.scrollIntoView?.({ block: "center" });
  }, [serverContactIssue, contactProblem]);
  const fieldInvalid = (field: ContactField) => showFieldErrors && (invalidContact.includes(field) || contactProblem === field);
  const phoneOk = !invalidContact.includes("phone") && contactProblem !== "phone";
  const fieldsOk =
    addr.line1.trim() !== "" && addr.city.trim() !== "" && addr.zip.trim() !== "" && phoneOk;
  // Manual guest addresses are checked by authenticated POST /api/orders after
  // the guest session is created. A preview map must not be an account gate.
  // The server verifies both the address and the configured borough coverage.
  // Delivery still needs staff confirmation before payment.
  const coverageReady = fulfillment === "pickup" || coverage?.key === addressKey && coverage.result.coverage === "eligible";
  const addressOk = fulfillment === "pickup" || fieldsOk && coverageReady;
  const storeClosed = !store.loading && !store.error && !store.preordersOpen;
  // The shop blocks a lone half dozen, but "Repetir pedido" and a bookmarked URL
  // both land here directly — re-check so the customer sees why instead of a 400.
  const ruleOk = useMemo(
    () =>
      halfDozenRuleOk(
        lines.map((l) => {
          const p = catalog.find((x) => x.id === l.productId);
          return { qty: l.qty, dozenFactor: p?.dozenFactor ?? 0, soloOk: p ? soloHalfOk(p) : false };
        })
      ),
    [lines, catalog]
  );
  const deliveryMissing = deliveryMinimumMissing(fulfillment, lines.map(line => ({ qty: line.qty, dozenFactor: catalog.find(p => p.id === line.productId)?.dozenFactor ?? 0 })));
  const deliveryWarning = deliveryMissing > 0 ? deliveryMinimumMessage(deliveryMissing, locale) : "";
  // ── Qué días se puede pedir ──────────────────────────────────────────
  //
  // Un día cerrado o completo se dice AQUÍ, con el carrito ya hecho, y no
  // después de poner la tarjeta. Antes el rechazo llegaba al final: la peor
  // manera posible de enterarse.
  const { dias: agendaDias, cargando: agendaLoading, error: agendaError } = useAgenda(store.preordersOpen);
  const docenasPedidas = useMemo(
    () =>
      lines.reduce((a, l) => {
        const p = catalog.find((x) => x.id === l.productId);
        return a + l.qty * (p?.dozenFactor ?? 0);
      }, 0),
    [lines, catalog]
  );
  const scheduleWarning = deliveryDateWarning(pickupDate, fulfillment, store, locale) || avisoDeFecha(agendaDias, pickupDate, docenasPedidas, locale);
  const avisoFecha = !dateOk && fulfillment === "pickup" ? t("ordering.dateLeadError", { date: minDate }) : serviceDateWarning(pickupDate, fulfillment, store, dateNow, locale) || scheduleWarning;
  const otrosDias = useMemo(
    () => (avisoFecha ? primerosLibres(agendaDias.filter(d => fulfillment !== 'delivery' || isDeliveryDate(d.fecha, store)), docenasPedidas, 3, minDate) : []),
    [avisoFecha, agendaDias, docenasPedidas, minDate, fulfillment, store]
  );

  function chooseFulfillment(next: "pickup" | "delivery") {
    if (thanksgivingSelected && next !== "delivery") return;
    // A fulfillment change must never silently replace the customer's selected date.
    // The schedule warning and date choices explain and resolve any incompatibility.
    setFulfillment(next);
    if (next === "delivery") setTimeSlot("morning");
    if (!dateEdited && !preferredDate) setInitialPickupDate(minServiceDate(next, store, dateNow));
  }

  const contactOk = !invalidContact.includes("name") && !invalidContact.includes("email") && contactProblem !== "name" && contactProblem !== "email";
  const missing = !hasItems ? (locale === "en" ? "Choose at least one product." : "Elige al menos un producto.")
    : deliveryWarning ? deliveryWarning
    : !ruleOk ? t("store.halfRule")
    : !coverageReady ? (locale === "en" ? "Check your delivery address above, or choose pickup." : "Comprueba tu dirección de entrega arriba, o elige retiro.")
    : !contactOk ? t(invalidContact.includes("name") || contactProblem === "name" ? "checkout.nameError" : "checkout.emailError")
    : !phoneOk ? t("checkout.phoneError")
    : !addressOk ? (locale === "en" ? "Complete your street address, city and ZIP code." : "Completa la calle, la ciudad y el código postal.")
    : avisoFecha || (storeClosed ? store.closedMessage : store.error ? t("ordering.unavailable") : store.loading ? t("ordering.loading") : "");
  const isOnline = payment === "card";
  const deliveryFee = fulfillment === "delivery" ? store.deliveryFeeCents : 0;
  const couponCartKey = JSON.stringify([totalCents, deliveryFee, fulfillment, pickupDate, lines.map(l => [l.productId, l.qty]).sort(([a], [b]) => String(a).localeCompare(String(b)))]);
  const latestCouponCart = useRef(couponCartKey);
  latestCouponCart.current = couponCartKey;
  const applicableCoupon = coupon?.cartKey === couponCartKey && coupon.ownerKey === couponOwnerKey && coupon.code === normalizeCode(couponInput) ? coupon : null;
  useEffect(() => {
    if (coupon && (coupon.cartKey !== couponCartKey || coupon.ownerKey !== couponOwnerKey)) {
      setCoupon(null);
      setCouponError(coupon.cartKey !== couponCartKey
        ? (locale === "en" ? "Your order changed. Apply the code again to check your discount." : "Tu pedido cambió. Aplica el código otra vez para comprobar el descuento.")
        : (locale === "en" ? "Your account changed. Check your promotion again." : "Tu cuenta cambió. Comprueba de nuevo la promoción."));
    }
  }, [coupon, couponCartKey, couponOwnerKey, locale]);
  const linkedPromotionPending = !promotion.ready || !!promotion.code && applicableCoupon?.code !== promotion.code
    || needsCouponAccount || needsGuestVerification && (!user || isGuest);
  const discountCents = applicableCoupon
    ? applicableCoupon.discountCents ?? discountFor({ type: applicableCoupon.type, value: applicableCoupon.value } as import("@/lib/types").Coupon, totalCents, deliveryFee)
    : 0;
  const baseTotal = Math.max(0, totalCents + deliveryFee - discountCents);
  // Optional card surcharge (config) — pickup paid online upfront only (mirrors the server).
  const cardFee =
    fulfillment === "pickup" && isOnline && store.cardFeePct > 0 && baseTotal > 0
      ? Math.round((baseTotal * store.cardFeePct) / 100)
      : 0;
  const grandTotal = baseTotal + cardFee;

  const orderPayload = {
    items: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
    fulfillment,
    timeSlot: fulfillment === "delivery" ? "morning" : timeSlot,
    pickupDate: pickupDate || null,
    address: fulfillment === "delivery" ? addr : null,
    customerPhone: phone || null,
    smsConsent,
    smsConsentLocale: locale,
    smsConsentVersion: SMS_CONSENT_VERSION,
    whatsappConsent,
    whatsappConsentLocale: locale,
    whatsappConsentVersion: WHATSAPP_CONSENT_VERSION,
    notificationChannel: whatsappConsent ? "whatsapp" : smsConsent ? "sms" : "none",
    locale,
    paymentMethod: zelleOnly ? "zelle" : fulfillment === "delivery" ? "card" : payment,
    ...(zelleOnly ? { checkoutMode: "zelle-link" } : {}),
    notes: notes || null,
    couponCode: applicableCoupon?.code || null,
  };
  const serializedOrder = JSON.stringify({ order: orderPayload, guestContact: !user || isGuest ? { name: guestName.trim(), email: guestEmail.trim().toLowerCase() } : null });
  useEffect(() => {
    if (phase !== "form") return;
    let current = true;
    void recoverableCheckoutRequestId(serializedOrder).then(requestId => {
      if (!current || !requestId) return;
      setOrderAttempt(attempt => attempt?.payload === serializedOrder && attempt.recoverable ? attempt
        : { payload: serializedOrder, requestId, recoverable: true });
    });
    return () => { current = false; };
  }, [serializedOrder, phase]);
  // A response may have been lost after the server reserved the order. Recover
  // only that identical request; changing any submitted detail restores the cutoff.
  const canRecoverAttempt = orderAttempt?.recoverable === true && orderAttempt.payload === serializedOrder;
  const canSubmit = !linkedPromotionPending && (canRecoverAttempt || hasItems && contactOk && dateOk && addressOk && phoneOk && store.preordersOpen && !store.loading && !store.error && ruleOk && !deliveryWarning && !scheduleWarning);
  // Re-entering the previous details is allowed after a closure. Sending them
  // still needs the exact digest above, or all the rules for a new order.
  const productsReady = hasStoredAttempt || orderAttempt?.recoverable === true || hasItems && ruleOk && store.preordersOpen && !store.loading && !store.error;
  const displayedDateWarning = canRecoverAttempt ? null : avisoFecha;
  const needsContact = !contactOk || !phoneOk || !addressOk;
  // Missing personal fields lead to the first field, without creating an order.
  // Availability, discount validation and recovery gates still block submission.
  const canCompleteDetails = needsContact && hasItems && ruleOk && dateOk && coverageReady && !deliveryWarning && !scheduleWarning
    && store.preordersOpen && !store.loading && !store.error && !linkedPromotionPending;
  function focusField(field: string) {
    const input = formPane.current?.querySelector<HTMLInputElement>(`[data-checkout-field="${field}"]`);
    input?.focus({ preventScroll: true });
    input?.scrollIntoView?.({ block: "center" });
  }
  function focusAddressIssue() { if (addressProblem) focusField(addressProblem.field); }
  function focusMissingDetails() {
    setShowFieldErrors(true);
    focusField(invalidContact[0] || contactProblem || (!addr.line1.trim() ? "street" : !addr.city.trim() ? "city" : "zip"));
  }
  useEffect(() => {
    if (phase !== "form" || quickStep !== 1 || fulfillment !== "delivery" || addressIssue?.addressKey !== addressKey) return;
    const input = formPane.current?.querySelector<HTMLInputElement>(`[data-checkout-field="${addressIssue.kind === "zip" ? "zip" : "street"}"]`);
    input?.focus({ preventScroll: true });
    input?.scrollIntoView?.({ block: "center" });
  }, [addressIssue, addressKey, fulfillment, quickStep, phase]);
  const availableDates = useMemo(() => primerosLibres(agendaDias.filter(day => isServiceDateValid(day.fecha, fulfillment, store, dateNow)), docenasPedidas, 60, minDate), [minDate, fulfillment, store, agendaDias, docenasPedidas, dateNow]);
  const dateChoices = availableDates.slice(0, 3);


  async function applyCoupon() {
    const code = couponInput.trim();
    const cartKey = couponCartKey;
    const userId = couponUserId;
    const ownerKey = couponOwnerKey;
    const selectedLink = getPromotionLink().code;
    const isCurrentOwner = () => latestCouponOwner.current.ownerKey === ownerKey && latestCouponOwner.current.code === code
      && (!selectedLink || getPromotionLink().code === selectedLink);
    if (!code || couponBusy) return;
    setCouponBusy(true);
    setCouponError("");
    setPendingCouponOrder(null);
    try {
      const token = isGuest && guestEmail.trim().toLowerCase() !== profile?.guestContactEmail ? null : await getToken();
      if (!isCurrentOwner()) return;
      const res = await fetch(
        `/api/coupons/validate?code=${encodeURIComponent(code)}&itemsCents=${totalCents}&feeCents=${deliveryFee}&fulfillment=${fulfillment}&pickupDate=${encodeURIComponent(pickupDate || "")}&cart=${encodeURIComponent(JSON.stringify(lines.map(l => ({ productId: l.productId, qty: l.qty }))))}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      const data = await res.json();
      if (!isCurrentOwner()) return;
      if (latestCouponCart.current !== cartKey) {
        setCouponError(locale === "en" ? "Your order changed. Apply the code again." : "Tu pedido cambió. Aplica el código otra vez.");
        return;
      }
      if (!res.ok || !data.valid) {
        setNeedsCouponAccount(data.requiresAccount === true);
        setNeedsGuestVerification(data.requiresEmailVerification === true);
        setCoupon(null);
        const reservedId = pendingOrderId(data.pendingOrderId);
        if (userId && reservedId) {
          setPendingCouponOrder({ orderId: reservedId, userId, code });
          return;
        }
        setCouponError(data.requiresAccount ? (locale === "en" ? "This promotion requires an account with a verified email. Sign in or register." : "Esta promoción requiere una cuenta con correo verificado. Inicia sesión o regístrate.") : data.requiresEmailVerification ? (locale === "en" ? "Verify your email below to apply this promotion." : "Verifica tu correo debajo para aplicar esta promoción.") : couponFailureCopy({ code, reason: data.reason || data.error, locale, lines: lines.map(l => ({ productId: l.productId, qty: l.qty })), date: pickupDate, fulfillment, fallback: t("checkout.couponInvalid") }));
        return;
      }
      setNeedsGuestVerification(false); setNeedsCouponAccount(false);
      setCoupon({ code: data.code, type: data.type as CouponType, value: Number(data.value) || 0, cartKey, ownerKey,
        ...(Number.isSafeInteger(data.discountCents) && data.discountCents >= 0 ? { discountCents: data.discountCents } : {}), gifts: Array.isArray(data.gifts) ? data.gifts : [], giftsFirstPurchaseOnly: data.giftsFirstPurchaseOnly === true });
    } catch {
      if (isCurrentOwner()) setCouponError(t("checkout.couponValidateError"));
    } finally {
      setCouponBusy(false);
    }
  }

  applyCouponRef.current = applyCoupon;

  useLinkedPromotionCheckout({
    promotion, input: couponInput, appliedCode: applicableCoupon?.code,
    validationKey: JSON.stringify([couponCartKey, couponOwnerKey]),
    ready: phase === "form" && hasItems && !store.loading && !store.error && !authLoading && !busy && (!thanksgivingSelected || (fulfillment === "delivery" && pickupDate === THANKSGIVING_DELIVERY_DATE)),
    busy: couponBusy,
    select: code => {
      setCouponInput(code); setCoupon(null); setCouponError(""); setPendingCouponOrder(null);
    },
    apply: applyCoupon,
  });

  function removeCoupon() {
    latestCouponOwner.current = { userId: couponUserId, ownerKey: couponOwnerKey, code: "" };
    clearPromotionLink(promotion.code);
    setCoupon(null);
    setCouponInput("");
    setNeedsGuestVerification(false); setNeedsCouponAccount(false);
    setCouponError("");
    setPendingCouponOrder(null);
  }

  async function placeOrder() {
    const resumeTarget = checkoutResumeTarget(window.location.search);
    if (resumeTarget) { router.replace(resumeTarget); return; }
    if (addressProblem) { focusAddressIssue(); return; }
    if (submitting.current || couponBusy || linkedPromotionPending) return;
    const recoveringAttempt = orderAttempt?.recoverable === true && orderAttempt.payload === serializedOrder;
    const currentDate = refreshDateLimit();
    if (!recoveringAttempt && !isServiceDateValid(pickupDate, fulfillment, store, currentDate)) {
      setError(fulfillment === "pickup" ? t("ordering.dateLeadError", { date: minServiceDate(fulfillment, store, currentDate) }) : serviceDateWarning(pickupDate, fulfillment, store, currentDate, locale) || t("ordering.dateLeadError", { date: minServiceDate(fulfillment, store, currentDate) }));
      focusField("date");
      return;
    }
    if (!canSubmit) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setPendingCouponOrder(null);
    const cartIdentity = checkoutCartIdentity(lines);
    const submittedLinkCode = promotion.code;
    try {
      const token = !user || (isGuest && (guestEmail.trim().toLowerCase() !== profile?.guestContactEmail || guestName.trim() !== profile?.name))
        ? await beginGuest({ name: guestName, email: guestEmail, phone, locale })
        : await getToken();
      if (!token) throw new Error(locale === "en" ? "Please try again." : "Inténtalo de nuevo.");
      let attempt = orderAttempt;
      if (!attempt || attempt.payload !== serializedOrder) {
        attempt = { payload: serializedOrder, requestId: await checkoutRequestId(serializedOrder), recoverable: false };
        setOrderAttempt(attempt);
      }
      // Authentication can take long enough to cross the cutoff after the click.
      const requestDate = refreshDateLimit();
      if (!recoveringAttempt && !isServiceDateValid(pickupDate, fulfillment, store, requestDate)) throw new Error(fulfillment === "pickup" ? t("ordering.dateLeadError", { date: minServiceDate(fulfillment, store, requestDate) }) : serviceDateWarning(pickupDate, fulfillment, store, requestDate, locale) || t("ordering.dateLeadError", { date: minServiceDate(fulfillment, store, requestDate) }));
      markCheckoutAttemptSent(attempt.requestId, pickupDate);
      setOrderAttempt({ ...attempt, recoverable: true });
      const res = await fetch("/api/orders", {
        method: "POST",
        signal: AbortSignal.timeout(30000),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...funnelHeaders() },
        body: JSON.stringify({ ...orderPayload, requestId: attempt.requestId }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.requiresEmailVerification || data.requiresAccount) {
          // The server completed this attempt with a terminal rejection. A new
          // verified submission must not replay that cached rejection forever.
          setOrderAttempt(null);
          clearCheckoutAttempt();
          setNeedsGuestVerification(data.requiresEmailVerification === true);
          setNeedsCouponAccount(data.requiresAccount === true);
          setCoupon(null);
          setCouponError(data.requiresAccount ? (locale === "en" ? "This promotion requires an account with a verified email. Sign in or register." : "Esta promoción requiere una cuenta con correo verificado. Inicia sesión o regístrate.") : locale === "en" ? "Verify your email again to apply this promotion." : "Verifica tu correo de nuevo para aplicar esta promoción.");
          return;
        }
        if (!data.retryable) {
          setOrderAttempt(null);
          clearCheckoutAttempt();
        }
        const reservedId = pendingOrderId(data.pendingOrderId);
        if (couponUserId && reservedId && orderPayload.couponCode
          && latestCouponOwner.current.userId === couponUserId
          && latestCouponOwner.current.code === orderPayload.couponCode) {
          setCoupon(null);
          setCouponError("");
          setPendingCouponOrder({ orderId: reservedId, userId: couponUserId, code: orderPayload.couponCode });
          return;
        }
        const addressKind = !data.retryable && fulfillment === "delivery" ? checkoutAddressIssue(data) : null;
        if (addressKind) {
          setAddressIssue({ kind: addressKind, addressKey });
          setShowFieldErrors(true);
          return;
        }
        throw new Error(customerErrorMessage(data.error, locale, t("checkout.createError")));
      }
      if (typeof data.orderId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.orderId)
        || !Number.isSafeInteger(data.totalCents) || data.totalCents < 0) throw new Error(t("checkout.createError"));
      rememberCheckoutOrder(data.orderId, cartIdentity);
      rememberCheckoutLocation(data.orderId);
      if (submittedLinkCode) clearPromotionLink(submittedLinkCode);

      // Save this address/phone to the profile so next time it pre-fills.
      if (fulfillment === "delivery" && saveAddr && user && !isGuest) {
        const address: DeliveryAddress = {
          line1: addr.line1.trim(),
          line2: addr.line2.trim() || null,
          city: addr.city.trim() || "New York",
          zip: addr.zip.trim(),
          instructions: addr.instructions.trim() || null,
          lat: addr.lat,
          lng: addr.lng,
        };
        void updateDoc(doc(db, "users", user.uid), { address, phone: phone.trim() || null }).catch(() => {});
      }

      if (data.requiresPayment && data.clientSecret) {
        // Pickup, card/wallet → pay now.
        setOrder({ orderId: data.orderId, orderNum: data.orderNum, clientSecret: data.clientSecret, totalCents: data.totalCents });
        setPhase("pay");
        clearCheckoutAttempt();
      } else if (fulfillment === "pickup" && payment === "zelle" && data.totalCents > 0) {
        // Pickup, Zelle → upload the receipt now.
        setOrder({ orderId: data.orderId, orderNum: data.orderNum, clientSecret: null, totalCents: data.totalCents });
        setPhase("zelle");
        clearCheckoutAttempt();
      } else {
        // Delivery → reserved; pay later once we confirm the date.
        clearCheckoutAttempt();
        clearOrderedCart(data.orderId);
        router.push(`/app/confirm?order=${data.orderId}`);
      }
    } catch (e) {
      if (e instanceof ContactValidationError) {
        setServerContactIssue({ field: e.field, value: contactValue[e.field] });
        setShowFieldErrors(true);
        return;
      }
      setError((e as Error).name === "TimeoutError" || e instanceof TypeError
        ? (locale === "en" ? "We could not confirm the response. Check your connection and try again to check this same order." : "No pudimos confirmar la respuesta. Revisa tu conexión y reintenta para comprobar este mismo pedido.")
        : (e as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const returnUrl =
    (typeof window !== "undefined" ? window.location.origin : "") +
    `/app/confirm?order=${order?.orderId ?? ""}`;

  return (
    <div className="checkout-flow">
      <header className="checkout-heading quick-heading">
        <button type="button" className="quick-back" disabled={busy} aria-label={t("common.back")}
          onClick={() => phase === "form" && quickStep > 0 ? setQuickStep(0) : phase !== "form" ? router.push(`/app/confirm?order=${order?.orderId ?? ""}`) : router.push("/app")}>
          <Icon name="arrowLeft" size={18} />
        </button>
        <div>
          <span className="quick-step-label">{locale === "en" ? "STEP" : "PASO"} {phase === "form" ? quickStep + 1 : 3} / 3</span>
          <h1 ref={stepHeading} tabIndex={-1}>{phase === "pay" ? t("checkout.titlePay") : phase === "zelle" ? t("checkout.titleZelle") : quickStep === 0 ? (locale === "en" ? "Choose your medialunas" : "Elige tus medialunas") : t("checkout.title")}</h1>
          {phase === "form" && quickStep === 0 && !thanksgivingSelected && <DeliveryServiceNotice locale={locale} />}
        </div>
      </header>
      <nav className="quick-progress" aria-label={locale === "en" ? "Order progress" : "Progreso del pedido"}>
        {(locale === "en" ? ["Choose", "Your details", fulfillment === "delivery" ? "Request" : "Payment"] : ["Elige", "Tus datos", fulfillment === "delivery" ? "Solicitud" : "Pago"]).map((label, index) => {
          const active = phase === "form" ? quickStep : 2;
          return <span key={label} aria-current={index === active ? "step" : undefined} className={index <= active ? "is-active" : ""}><b>{index < active ? "✓" : index + 1}</b>{label}</span>;
        })}
      </nav>

      {phase === "zelle" && order ? <ZelleProof orderId={order.orderId} orderNum={order.orderNum} totalCents={order.totalCents} onDone={() => {
        clearCheckoutAttempt(); clearOrderedCart(order.orderId); router.push(`/app/confirm?order=${order.orderId}`);
      }} /> : <>
      <div ref={formPane} className="pane-2col checkout-form quick-order">
        {phase === "form" && <PromotionLinkNotice checkout applied={!!promotion.code && applicableCoupon?.code === promotion.code} busy={couponBusy || busy} reason={couponError || (pendingCouponOrderId ? t("checkout.couponReserved") : "")} onRemove={removeCoupon} onRetry={hasItems ? applyCoupon : undefined} />}
        {phase === "form" && thanksgivingSelected && !thanksgivingBasketReady && hasItems && <div className="quick-alert" role="status" style={{ padding: "12px 18px" }}>
          <strong>{locale === "en" ? "Thanksgiving combo — $35 + delivery" : "Combo Thanksgiving — $35 + delivery"}</strong>
          <p>{locale === "en" ? "You have items in your cart. We won't replace them without your permission." : "Ya tienes productos en el carrito. No los reemplazaremos sin tu permiso."}</p>
          <button type="button" className="btn btn-primary" disabled={!thanksgivingPresetReady || busy} onClick={() => { setCart({ ...THANKSGIVING_PRESET }); setQuickStep(1); setCoupon(null); setCouponError(""); }}>
            {locale === "en" ? "Replace cart with the $35 combo" : "Cambiar carrito por el combo de $35"}
          </button>
          {!thanksgivingPresetReady && <small>{locale === "en" ? "Some items in this combo are currently unavailable." : "Algunos productos del combo no están disponibles ahora."}</small>}
        </div>}
        <div className="pane-side">
          {phase === "form" && quickStep === 0 ? <QuickOrderProducts /> : <details className="quick-summary">
            <summary><span>{locale === "en" ? "Your order" : "Tu pedido"}</span><strong>{fmtCents(order === null ? grandTotal : order.totalCents)}</strong><Icon name="chevronRight" size={16} /></summary>
            <div className="quick-summary-body">
              {order && <strong>{order.orderNum}</strong>}
              {lines.map(l => <div key={l.productId} className="quick-price-row"><span>{nameFor(l.productId, l.name)} × {fmtQtyUnit(l.unit, l.qty, locale)}</span>{phase === "form" && <strong>{fmtCents(l.lineTotalCents)}</strong>}</div>)}
              {phase === "form" && <>
                {deliveryFee > 0 && <div className="quick-price-row"><span>{t("checkout.shipping")}</span><strong>{fmtCents(deliveryFee)}</strong></div>}
                {applicableCoupon?.gifts?.map(gift => <div key={`gift-${gift.productId}`} className="quick-price-row"><span>{nameFor(gift.productId, gift.name)} × {gift.giftUnits} u · {applicableCoupon.giftsFirstPurchaseOnly ? (locale === "en" ? "First-purchase gift" : "Regalo de primera compra") : (locale === "en" ? "Free gift" : "Regalo")}</span><strong>{fmtCents(0)}</strong></div>)}
                {discountCents > 0 && coupon && <div className="quick-price-row"><span>{coupon.code}</span><strong>−{fmtCents(discountCents)}</strong></div>}
                {cardFee > 0 && <div className="quick-price-row"><span>{t("checkout.cardFee", { pct: store.cardFeePct })}</span><strong>{fmtCents(cardFee)}</strong></div>}
                <button type="button" className="quick-edit" onClick={() => setQuickStep(0)}>{locale === "en" ? "← Edit products" : "← Editar productos"}</button>
              </>}
            </div>
          </details>}
        </div>

        {phase === "form" && deliveryWarning && <div className="quick-alert" role="status"><p>{deliveryWarning}</p><div className="quick-inline-actions">
          {quickStep === 1 && <button type="button" className="btn" onClick={() => setQuickStep(0)}>{locale === "en" ? "Add products" : "Añadir productos"}</button>}
          {!thanksgivingSelected && <button type="button" className="btn" onClick={() => chooseFulfillment("pickup")}>{locale === "en" ? "Choose pickup" : "Elegir retiro"}</button>}
        </div></div>}

        <div className="pane-main" style={phase === "form" && quickStep === 0 ? { display: "none" } : undefined}>
        {phase === "form" ? <>
          {storeClosed && <div className="quick-alert"><strong>{t("store.closedTitle")}</strong><p>{store.closedMessage}</p></div>}
          {!ruleOk && <div className="quick-alert"><strong>{t("store.completeTitle")}</strong><p>{t("store.halfRule")}</p></div>}

          <section className="quick-section" aria-labelledby="checkout-delivery-title">
            <h2 id="checkout-delivery-title">{locale === "en" ? "How would you like it?" : "¿Cómo lo recibes?"}</h2>
            {thanksgivingSelected ? <div className="quick-info" role="status" style={{ padding: 12 }}>
              <strong><Icon name="truck" size={16} /> {locale === "en" ? "Delivery selected automatically" : "Delivery seleccionado automáticamente"}</strong>
              <p style={{ margin: "4px 0 0" }}>{locale === "en" ? `Only November 26 · Delivery fee ${fmtCents(store.deliveryFeeCents)} is separate.` : `Solo el 26 de noviembre · El delivery de ${fmtCents(store.deliveryFeeCents)} se cobra aparte.`}</p>
            </div> : <div className="nac-seg" style={{ "--nac-seg-i": fulfillment === "delivery" ? 1 : 0 } as React.CSSProperties}>
              <span className="nac-seg-thumb" aria-hidden />
              <FulfillmentButton active={fulfillment === "pickup"} onClick={() => chooseFulfillment("pickup")} title={<IconLabel name="pin" size={16}>{t("checkout.pickupTitle")}</IconLabel>} sub={locale === "en" ? "East Harlem, Manhattan · No delivery fee" : "East Harlem, Manhattan · Sin coste de envío"} />
              <FulfillmentButton active={fulfillment === "delivery"} onClick={() => chooseFulfillment("delivery")} title={<IconLabel name="truck" size={16}>{t("checkout.deliveryTitle")}</IconLabel>} sub={deliveryCoverageLabel(store, locale)} />
            </div>}
            {fulfillment === "pickup" && store.pickupPoints.length > 0 && <p className="quick-location"><Icon name="pin" size={15} />{store.pickupPoints.join(" · ")}</p>}
            {fulfillment === "delivery" && <>
              <p className="quick-hint">{t("checkout.noChargeNow")}</p>
              <p className="quick-location"><strong>{deliveryDaysLabel(store, locale)} · {deliveryWindowLabel(store, locale)}</strong><br />{fmtCents(store.deliveryFeeCents)} {locale === "en" ? "delivery" : "de envío"} · {locale === "en" ? "Minimum" : "Mínimo"} {MIN_DELIVERY_MEDIALUNAS} medialunas</p>
              <DeliveryAvailability key={deliveryOwner === null ? "unsigned" : `user:${deliveryOwner}`} locale={locale} config={store} initialAddress={addr} restoreStoredAddress={false} invalidField={addressProblem?.field} errorDescriptionId={addressProblem ? "checkout-address-error" : undefined}
                onAddressEdit={draft => { markAddressEdited(); setCoverage(null); setAddressIssue(null); setAddr(current => ({ ...current, ...draft, lat: null, lng: null })); }}
                onAddressChecked={address => { setAddressIssue(null); setAddr(current => ({ ...current, ...address })); setCoverage({ key: checkoutAddressKey(address), result: { coverage: "eligible", code: null, address, formattedAddress: null, message: "" } }); }}
                onResult={result => setCoverage({ key: result.coverage === "eligible" && result.address ? checkoutAddressKey(result.address) : addressKey, result })}
                onPickup={() => chooseFulfillment("pickup")} />
              <label>{t("delivery.unitOpt")}<input className="field" autoComplete="address-line2" value={addr.line2} onChange={event => { markAddressEdited(); setAddr(current => ({ ...current, line2: event.target.value })); }} /></label>
              <label>{t("delivery.driverInstructions")}<input className="field" value={addr.instructions} onChange={event => { markAddressEdited(); setAddr(current => ({ ...current, instructions: event.target.value })); }} /></label>
              {addressProblem && <div className="quick-address-error" id="checkout-address-error" role="alert"><strong>{addressProblem.title}</strong><p>{addressProblem.message}</p><a href="mailto:orders@notacroissant.com">{addressProblem.help}</a></div>}
              {user && !isGuest && <label className="quick-save-address"><input type="checkbox" checked={saveAddr} onChange={e => setSaveAddr(e.target.checked)} />{t("checkout.saveAddress")}</label>}
            </>}
            <div className="quick-date">
              <h3>{thanksgivingSelected ? (locale === "en" ? "Your delivery date" : "Tu fecha de entrega") : (locale === "en" ? "Choose a date" : "Elige una fecha")}</h3>
              {thanksgivingSelected ? <>
                <div className="quick-info" style={{ padding: 14, border: "1px solid var(--line)", borderRadius: 12 }} role="status">
                  <strong style={{ fontSize: 17 }}>{locale === "en" ? "Thursday, November 26, 2026" : "Jueves 26 de noviembre de 2026"}</strong>
                  <p style={{ margin: "4px 0 0" }}>{locale === "en" ? "Selected automatically with THANKSNOT35." : "Seleccionada automáticamente con THANKSNOT35."}</p>
                </div>
                {displayedDateWarning && <div id="checkout-date-error" className="quick-field-error" role="alert">{displayedDateWarning} {locale === "en" ? "Remove this promotion to choose a different date." : "Quita esta promoción para elegir otra fecha."}</div>}
              </> : <>
                <div className="quick-date-choices">{dateChoices.map(date => <button key={date} type="button" aria-pressed={date === pickupDate} onClick={() => setPickupDate(date)}>{new Date(`${date}T12:00:00Z`).toLocaleDateString(locale === "en" ? "en-US" : "es-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</button>)}</div>
                <label>{t("checkout.preferredDate")}{fulfillment === "pickup" ? <input type="date" data-checkout-field="date" aria-label={t("checkout.preferredDate")} className="field" value={pickupDate} min={minDate} aria-invalid={!!displayedDateWarning} aria-describedby={displayedDateWarning ? "checkout-date-error" : undefined} onChange={e => setPickupDate(e.target.value)} /> : <select data-checkout-field="date" aria-label={t("checkout.preferredDate")} className="field" value={pickupDate} aria-invalid={!!displayedDateWarning} aria-describedby={displayedDateWarning ? "checkout-date-error" : undefined} onChange={e => setPickupDate(e.target.value)}>
                  <option value="">{locale === "en" ? "Choose an available date" : "Elige una fecha disponible"}</option>
                  {pickupDate && !availableDates.includes(pickupDate) && <option value={pickupDate} disabled>{pickupDate} · {locale === "en" ? "check availability" : "revisa disponibilidad"}</option>}
                  {availableDates.map(date => <option key={date} value={date}>{new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(date + "T12:00:00Z"))}</option>)}
                </select>}</label>
                {agendaLoading ? <p role="status">{locale === "en" ? "Checking dates…" : "Consultando fechas…"}</p> : agendaError ? <p role="status">{locale === "en" ? "We couldn't load dates. Reload to try again." : "No pudimos cargar las fechas. Recarga para volver a intentarlo."}</p> : !availableDates.length && <p role="status">{locale === "en" ? "No dates are available right now." : "No quedan fechas disponibles por ahora."}</p>}
                <small>{serviceLeadTimeLabel(fulfillment, store, locale)}</small>
                {pickupDate && !displayedDateWarning && <DeliveryOrderDeadline date={pickupDate} fulfillment={fulfillment} store={store} locale={locale} />}
                {displayedDateWarning && <div id="checkout-date-error" className="quick-field-error" role="status">{displayedDateWarning}{otrosDias.length > 0 && <div className="quick-date-choices">{otrosDias.map(date => <button key={date} type="button" onClick={() => setPickupDate(date)}>{new Date(`${date}T12:00:00Z`).toLocaleDateString(locale === "en" ? "en-US" : "es-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</button>)}</div>}</div>}
              </>}
            </div>
            {(!thanksgivingSelected || fulfillment === "delivery") && <TimeSlotPicker value={timeSlot} onChange={setTimeSlot} locale={locale} deliverySchedule={fulfillment === "delivery" ? store : undefined} />}
            <details className="quick-info"><summary>{locale === "en" ? "Pickup & delivery details" : "Detalles de retiro y delivery"}</summary><FulfillmentInfo store={store} locale={locale} zelleOnly={zelleOnly} /></details>
          </section>


          <section className="quick-section" aria-labelledby="checkout-contact-title">
            <h2 id="checkout-contact-title">{locale === "en" ? "Who is it for?" : "¿Para quién es?"}</h2>
            {(!user || isGuest) ? <>
              <p>{needsCouponAccount ? (locale === "en" ? "Sign in or create an account to use this promotion." : "Inicia sesión o crea una cuenta para usar esta promoción.") : (locale === "en" ? "No account needed. Your order link arrives by email." : "Sin crear cuenta. El enlace de tu pedido llega por correo.")}</p>
              <label>{locale === "en" ? "Name" : "Nombre"}<input className="field" data-checkout-field="name" autoComplete="name" maxLength={100} aria-required="true" aria-invalid={fieldInvalid("name")} aria-describedby={fieldInvalid("name") ? "checkout-name-error" : undefined} value={guestName} onChange={e => setGuestName(e.target.value)} /></label>
              {fieldInvalid("name") && <p id="checkout-name-error" role="alert" className="quick-field-error">{t("checkout.nameError")}</p>}
              <label>{locale === "en" ? "Email" : "Correo"}<input className="field" data-checkout-field="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} aria-required="true" aria-invalid={fieldInvalid("email")} aria-describedby={fieldInvalid("email") ? "checkout-email-error" : undefined} value={guestEmail} onChange={e => setGuestEmail(e.target.value)} /></label>
              {fieldInvalid("email") && <p id="checkout-email-error" role="alert" className="quick-field-error">{t("checkout.emailError")}</p>}
            </> : <p>{profile?.name}{user.email ? ` · ${user.email}` : ""}</p>}
            <label>{t("checkout.phoneLabel")}<input type="tel" data-checkout-field="phone" aria-label={t("checkout.phoneLabel")} autoComplete="tel" className="field" placeholder={fulfillment === "delivery" ? t("delivery.contactPhone") : t("common.phonePlaceholder")} value={phone} maxLength={40} aria-required="true" aria-invalid={fieldInvalid("phone")} aria-describedby={fieldInvalid("phone") ? "checkout-phone-error" : undefined} onChange={e => changePhone(e.target.value)} /></label>
            {fieldInvalid("phone") && <p id="checkout-phone-error" role="alert" className="quick-field-error">{t("checkout.phoneError")}</p>}
            <small>{fulfillment === "delivery" ? (locale === "en" ? "Use a number we can reach during delivery." : "Indica un número donde podamos localizarte durante el reparto.") : t("checkout.phoneNote")}</small>
            {(!user || isGuest) && <a className="quick-login" href={zelleOnly ? "/login?next=%2Fapp%2Forder" : "/login?next=%2Fapp%2Fcheckout"}>{locale === "en" ? "Already have an account? Sign in" : "¿Ya tienes cuenta? Inicia sesión"}</a>}
          </section>

          <section className="quick-section" aria-labelledby="checkout-updates-title">
            <h2 id="checkout-updates-title">{locale === "en" ? "Order updates (optional)" : "Avisos de tu pedido (opcional)"}</h2>
            <p>{locale === "en" ? "Choose WhatsApp or SMS. You can continue without selecting either." : "Elige WhatsApp o SMS. Puedes continuar sin marcar ninguno."}</p>
            {/* Keep both options and their full disclosures visible; never infer consent. */}
            <WhatsappConsent checked={whatsappConsent} onChange={checked => { setWhatsappConsent(checked); if (checked) setSmsConsent(false); }} locale={locale} />
            <SmsConsent checked={smsConsent} onChange={checked => { setSmsConsent(checked); if (checked) setWhatsappConsent(false); }} locale={locale} />
            <p className="quick-email-note">{t("checkout.emailUpdates")}</p>
            {user?.emailVerified && !isGuest && hasItems && !hasStoredAttempt && !thanksgivingSelected && store.preordersOpen &&
              <CartReminder key={user.uid} user={user} locale={locale} />}
          </section>


          {fulfillment === "pickup" && <section className="quick-section" aria-labelledby="checkout-payment-title">
            <h2 id="checkout-payment-title">{locale === "en" ? "How will you pay?" : "¿Cómo prefieres pagar?"}</h2>
            {zelleOnly ? <p>{locale === "en" ? "Zelle · transfer in your bank app, then upload the receipt." : "Zelle · haces la transferencia en tu banco y subes el comprobante."}</p> : <div className="quick-payments">
              <PaymentRow active={payment === "zelle"} onClick={() => setPayment("zelle")} icon={<Icon name="bank" size={20} />} label="Zelle" hint={locale === "en" ? "Transfer + receipt" : "Transferencia + foto"} />
              <PaymentRow active={payment === "card"} onClick={() => setPayment("card")} icon={<Icon name="card" size={20} />} label={t("checkout.card")} hint={locale === "en" ? "Pay here" : "Paga aquí"} />
            </div>}
            {cardFee > 0 && <small>{t("checkout.cardFee", { pct: store.cardFeePct })}: {fmtCents(cardFee)} · {locale === "en" ? "included in total" : "incluido en el total"}</small>}
          </section>}

          <div className="quick-extras">
            <details className="quick-info" open={promotion.code || couponError ? true : undefined}>
            <summary>{locale === "en" ? "Have a discount code?" : "¿Tienes un código de descuento?"}</summary>
            <div style={{ flex: "none" }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 6 }}>
                {t("checkout.couponLabel")}
              </div>
              {applicableCoupon ? (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "var(--cream-alt)", borderRadius: 12, padding: "10px 14px" }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "var(--terracotta)" }}>
                    <IconLabel name="tag" size={12}>{t("checkout.couponApplied", { code: applicableCoupon.code })}</IconLabel>
                  </span>
                  <button onClick={removeCoupon} className="btn" style={{ background: "transparent", border: "none", color: "var(--text-faint)", fontSize: 12.5, padding: 0 }}>
                    {t("checkout.couponRemove")}
                  </button>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    className="field"
                    aria-label={t("checkout.couponLabel")}
                    maxLength={40}
                    autoCapitalize="characters"
                    placeholder={t("checkout.couponPlaceholder")}
                    value={couponInput}
                    onChange={(e) => {
                      clearPromotionLink(promotion.code);
                      setCouponInput(e.target.value.toUpperCase());
                      setCoupon(null);
                      setNeedsGuestVerification(false); setNeedsCouponAccount(false);
                      setCouponError("");
                      setPendingCouponOrder(null);
                    }}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyCoupon(); } }}
                    style={{ flex: 1, textTransform: "uppercase" }}
                  />
                  <button
                    onClick={applyCoupon}
                    className="btn"
                    disabled={couponBusy || !couponInput.trim()}
                    style={{ background: "var(--ink)", color: "var(--cream)", padding: "0 18px", fontSize: 13, fontWeight: 700, flex: "none" }}
                  >
                    {couponBusy ? "…" : t("checkout.couponApply")}
                  </button>
                </div>
              )}
              {needsCouponAccount && <Link className="btn" onClick={() => selectPromotionLink(couponInput)} href={zelleOnly ? "/login?next=%2Fapp%2Forder" : "/login?next=%2Fapp%2Fcheckout"}>{locale === "en" ? "Sign in or create an account" : "Iniciar sesión o crear cuenta"}</Link>}
              {needsGuestVerification && (!user || isGuest) && <GuestPromotionVerification key={guestEmail.trim().toLowerCase()} locale={locale} email={guestEmail.trim()} token={async () => {
                if (invalidContact.length) { focusMissingDetails(); return null; }
                return !user || (isGuest && (guestEmail.trim().toLowerCase() !== profile?.guestContactEmail || guestName.trim() !== profile?.name))
                  ? beginGuest({ name: guestName, email: guestEmail, phone, locale }) : getToken();
              }} onVerified={() => { void applyCouponRef.current(); }} />}
              {(needsCouponAccount || needsGuestVerification && (!user || isGuest)) && <button type="button" className="btn" onClick={removeCoupon}>
                {locale === "en" ? "Continue without promotion" : "Continuar sin promoción"}
              </button>}
              {couponError && <div role="alert" style={{ fontSize: 11.5, color: "var(--terracotta)", marginTop: 5 }}>{couponError}</div>}
            </div>

            </details>
            {pendingCouponOrderId && <div role="status" className="quick-info" style={{ fontSize: 13, lineHeight: 1.5 }}>
              <p style={{ margin: "0 0 8px" }}>{t("checkout.couponReserved")}</p>
              <Link href={`/app/orders#order-${pendingCouponOrderId}`} style={{ color: "var(--terracotta)", fontWeight: 700, textDecoration: "underline" }}>
                {t("checkout.couponResume")}
              </Link>
              <p style={{ margin: "8px 0 0", fontSize: 11.5 }}>
                <Link href="/refunds" style={{ color: "var(--text-faint)", textDecoration: "underline" }}>{t("checkout.couponPendingHelp")}</Link>
              </p>
            </div>}

            <details className="quick-info"><summary>{locale === "en" ? "Add a note (optional)" : "Añadir una nota (opcional)"}</summary><label>{locale === "en" ? "Order notes (optional)" : "Notas del pedido (opcional)"}<textarea className="field" maxLength={1000} value={notes} onChange={e => setNotes(e.target.value)} rows={2} /></label></details>
          </div>
        </> : order?.clientSecret && <section className="quick-section"><h2>{locale === "en" ? "Pay to finish your order" : "Paga para terminar el pedido"}</h2><StripePayment clientSecret={order.clientSecret} totalCents={order.totalCents} returnUrl={returnUrl} onSuccess={() => {
          clearCheckoutAttempt(); clearOrderedCart(order.orderId); router.push(`/app/confirm?order=${order.orderId}`);
        }} /></section>}
        </div>
      </div>

      {phase === "form" && <footer className="quick-dock">
        <div className="quick-dock-inner">
          {error && <p role="alert" className="quick-field-error">{error}</p>}
          {quickStep === 0 ? <>
            {!productsReady && <p role="status" className="quick-dock-hint">{storeClosed ? store.closedMessage : store.error ? t("ordering.unavailable") : !hasItems ? (locale === "en" ? "Choose a product to get started." : "Elige un producto para comenzar.") : !ruleOk ? t("store.halfRule") : t("ordering.loading")}</p>}
            <div className="quick-dock-action"><div><span>{t("checkout.subtotal")}</span><strong>{fmtCents(totalCents)}</strong></div><button type="button" className="btn btn-terracotta" disabled={!productsReady} onClick={() => setQuickStep(1)}>{locale === "en" ? "Continue to my details →" : "Continuar con mis datos →"}</button></div>
            <small>{needsCouponAccount ? (locale === "en" ? "Account required for this promotion" : "Esta promoción requiere cuenta") : (locale === "en" ? "No account needed" : "Sin crear cuenta")}</small>
          </> : <>
            {canRecoverAttempt ? <p className="quick-dock-hint" role="status">{t("checkout.previousAttemptHint")}</p> : !canSubmit && missing ? <p className="quick-dock-hint" role="status">{missing}</p> : null}
            <div className="quick-dock-action"><div><span>{t("common.total")}</span><strong>{fmtCents(grandTotal)}</strong></div>
              <button type="button" className="btn btn-terracotta" onClick={addressProblem ? focusAddressIssue : canSubmit ? placeOrder : focusMissingDetails} disabled={busy || couponBusy || !(addressProblem || canSubmit || canCompleteDetails)}>
                {busy ? (locale === "en" ? "Please wait…" : "Un momento…") : addressProblem ? addressProblem.action : canRecoverAttempt ? t("checkout.checkPreviousAttempt") : storeClosed ? t("checkout.storeClosed") : canCompleteDetails ? (locale === "en" ? "Complete my details" : "Completar mis datos") : fulfillment === "delivery" ? t("checkout.reserveOrder") : payment === "zelle" ? t("checkout.continueZelle") : t("checkout.payTotal", { total: fmtCents(grandTotal) })}
              </button>
            </div>
            <small>{fulfillment === "delivery" ? t("checkout.noChargeNow") : payment === "zelle" ? (locale === "en" ? "Next: transfer details and receipt" : "Siguiente: datos de transferencia y comprobante") : (locale === "en" ? "Next: enter your card details" : "Siguiente: introduce los datos de tu tarjeta")}</small>
          </>}
        </div>
      </footer>}
      </>}
    </div>
  );
}



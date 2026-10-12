"use client";

import "./quick-order.css";

import GuestOrderNotice from "@/components/portal/GuestOrderNotice";
import SmsConsent from "@/components/portal/SmsConsent";
import { normalizeSmsPhone, SMS_CONSENT_VERSION } from "@/lib/smsConsent";
import QuickOrderProducts from "@/components/portal/QuickOrderProducts";
import { FulfillmentInfo } from "@/components/OrderInformation";
import TimeSlotPicker from '@/components/TimeSlotPicker';
import { deliveryDateWarning, isDeliveryDate } from '@/lib/serviceSchedule';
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
import { fmtCents, fmtQtyUnit, isPickupDateValid, minPickupDate } from "@/lib/format";
import { useAgenda, avisoDeFecha, primerosLibres } from "@/components/useAgenda";
import { deliveryMinimumMissing, deliveryMinimumMessage, MIN_DELIVERY_MEDIALUNAS } from "@/lib/deliveryMinimum";
import { halfDozenRuleOk, MIN_LEAD_HOURS, soloHalfOk } from "@/lib/catalog";
import { useStoreConfig } from "@/components/useStoreConfig";
import { usePickupDateLimit } from "@/components/usePickupDateLimit";
import type { CouponType, DeliveryAddress, Order } from "@/lib/types";
import { discountFor, normalizeCode } from "@/lib/coupon";
import DeliveryFields, { EMPTY_ADDR, type AddrState } from "@/components/portal/DeliveryFields";
import { useZelleUpload } from "@/components/portal/useZelleUpload";
import Icon, { IconLabel } from "@/components/ui/Icon";
import SectionLabel from "@/components/ui/SectionLabel";
import { checkoutRequestId, clearCheckoutAttempt, hasRecoverableCheckoutAttempt, markCheckoutAttemptSent, recoverableCheckoutRequestId, rememberedSentPickupDate } from "@/lib/checkoutAttempt";
import { checkoutCartIdentity, consumeCheckoutOrder, rememberCheckoutOrder } from "@/lib/checkoutCart";
import PromotionLinkNotice from "@/components/PromotionLinkNotice";
import { clearPromotionLink, getPromotionLink, usePromotionLink } from "@/lib/promotionLinkClient";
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
 * Había un botón de Apple Pay / Google Pay arriba del todo, y se quitó porque
 * el obrador no los usa. El tipo del pedido (`PaymentMethod`) sigue conociendo
 * "apple" y "google": hay pedidos viejos guardados con ese método, y el panel,
 * los reembolsos y las comisiones tienen que seguir sabiendo leerlos.
 */
type Payment = "card" | "zelle";

function pendingOrderId(value: unknown): string | null {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : null;
}

export default function CheckoutPage() {
  const router = useRouter();
  const zelleOnly = usePathname() === "/app/order";
  const formPane = useRef<HTMLDivElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const { lines, totalCents, hasItems, clear, catalog, preferredDate, setPreferredDate, fulfillment, setFulfillment, timeSlot, setTimeSlot } = useCart();
  const currentCart = useRef({ lines, clear });
  currentCart.current = { lines, clear };
  const clearOrderedCart = (orderId: string) => {
    const latest = currentCart.current;
    if (consumeCheckoutOrder(orderId, latest.lines, latest.lines)) latest.clear();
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

  const { minDate, now: dateNow, refresh: refreshDateLimit } = usePickupDateLimit();
  // The date already shown in the form stays selected if its cutoff passes.
  const [initialPickupDate, setInitialPickupDate] = useState(minDate);
  useEffect(() => {
    const remembered = rememberedSentPickupDate();
    if (remembered) setInitialPickupDate(remembered);
  }, []);
  const pickupDate = preferredDate || initialPickupDate;
  const setPickupDate = (date: string) => { setPreferredDate(date); setError(""); };
  const [selectedPayment, setPayment] = useState<Payment>("card");
  const payment: Payment = zelleOnly ? "zelle" : selectedPayment;
  const [notes, setNotes] = useState("");

  // Delivery details
  const [addr, setAddr] = useState<AddrState>(EMPTY_ADDR);
  const [phone, setPhone] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  useEffect(() => { setSmsConsent(false); }, [locale]);
  const [saveAddr, setSaveAddr] = useState(true);
  const editedDelivery = useRef({ address: false, phone: false });
  const markAddressEdited = () => {
    editedDelivery.current.address = true;
  };
  const changePhone = (value: string) => {
    editedDelivery.current.phone = true;
    if (normalizeSmsPhone(value) !== normalizeSmsPhone(phone)) setSmsConsent(false);
    setPhone(value);
  };

  // Discount coupon. A preview belongs to this cart AND this account.
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; type: CouponType; value: number; cartKey: string; ownerKey: string; discountCents?: number; gifts?: import("@/lib/types").OrderItem[]; giftsFirstPurchaseOnly?: boolean } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState("");
  const [pendingCouponOrder, setPendingCouponOrder] = useState<{ orderId: string; userId: string; code: string } | null>(null);
  const couponUserId = user && !isGuest ? user.uid : null;
  const couponOwnerKey = `${couponUserId ?? "guest"}:${user?.emailVerified === true ? "verified" : "unverified"}`;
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
  const [order, setOrder] = useState<{ orderId: string; orderNum: string; clientSecret: string | null; totalCents: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    formPane.current?.scrollTo?.({ top: 0 });
    stepHeading.current?.focus({ preventScroll: true });
  }, [quickStep, phase, zelleOnly]);

  const dateOk = isPickupDateValid(pickupDate, dateNow);
  const phoneOk = phone.trim() !== ""; // needed to coordinate the final date
  const fieldsOk =
    addr.line1.trim() !== "" && addr.city.trim() !== "" && addr.zip.trim() !== "" && phoneOk;
  // Manual guest addresses are checked by authenticated POST /api/orders after
  // the guest session is created. A preview map must not be an account gate.
  // The server rejects imprecise results and preserves null coordinates when
  // Maps is unavailable; delivery still needs staff confirmation before payment.
  const addressOk = fulfillment === "pickup" || fieldsOk;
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
  const { dias: agendaDias } = useAgenda(store.preordersOpen);
  const docenasPedidas = useMemo(
    () =>
      lines.reduce((a, l) => {
        const p = catalog.find((x) => x.id === l.productId);
        return a + l.qty * (p?.dozenFactor ?? 0);
      }, 0),
    [lines, catalog]
  );
  const scheduleWarning = deliveryDateWarning(pickupDate, fulfillment, store, locale) || avisoDeFecha(agendaDias, pickupDate, docenasPedidas, locale);
  const avisoFecha = !dateOk ? t("ordering.dateLeadError", { date: minDate }) : scheduleWarning;
  const otrosDias = useMemo(
    () => (avisoFecha ? primerosLibres(agendaDias.filter(d => fulfillment !== 'delivery' || isDeliveryDate(d.fecha, store)), docenasPedidas, 3, minDate) : []),
    [avisoFecha, agendaDias, docenasPedidas, minDate, fulfillment, store.deliveryDays, store.deliveryExceptions]
  );

  function chooseFulfillment(next: "pickup" | "delivery") {
    if (next === "delivery" && (!dateOk || !isDeliveryDate(pickupDate, store) || avisoDeFecha(agendaDias, pickupDate, docenasPedidas, locale))) {
      // Keep a valid selected date; otherwise offer the earliest permitted day,
      // respecting both delivery exceptions and known production capacity.
      const start = new Date(minDate + "T12:00:00Z").getTime();
      for (let offset = 0; offset < 90; offset++) {
        const date = new Date(start + offset * 86400000).toISOString().slice(0, 10);
        if (isDeliveryDate(date, store) && !avisoDeFecha(agendaDias, date, docenasPedidas, locale)) {
          setPickupDate(date);
          break;
        }
      }
    }
    setFulfillment(next);
  }

  const contactOk = !!user && !isGuest || (guestName.trim().length >= 2 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.trim()));
  const missing = !hasItems ? (locale === "en" ? "Choose at least one product." : "Elige al menos un producto.")
    : deliveryWarning ? deliveryWarning
    : !ruleOk ? t("store.halfRule")
    : !contactOk ? (locale === "en" ? "Enter your name and a valid email." : "Completa tu nombre y un correo válido.")
    : !phoneOk ? (locale === "en" ? "Add your contact phone number." : "Añade tu teléfono de contacto.")
    : !addressOk ? (locale === "en" ? "Complete your street address, city and ZIP code." : "Completa la calle, la ciudad y el código postal.")
    : avisoFecha || (storeClosed ? store.closedMessage : store.error ? t("ordering.unavailable") : store.loading ? t("ordering.loading") : "");
  const isOnline = payment === "card";
  const deliveryFee = fulfillment === "delivery" ? store.deliveryFeeCents : 0;
  const couponCartKey = JSON.stringify([totalCents, deliveryFee, fulfillment, lines.map(l => [l.productId, l.qty]).sort(([a], [b]) => String(a).localeCompare(String(b)))]);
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
  const linkedPromotionPending = !promotion.ready || !!promotion.code && applicableCoupon?.code !== promotion.code;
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
    timeSlot,
    pickupDate: pickupDate || null,
    address: fulfillment === "delivery" ? addr : null,
    customerPhone: phone || null,
    smsConsent,
    smsConsentLocale: locale,
    smsConsentVersion: SMS_CONSENT_VERSION,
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
      const token = await getToken();
      if (!isCurrentOwner()) return;
      const res = await fetch(
        `/api/coupons/validate?code=${encodeURIComponent(code)}&itemsCents=${totalCents}&feeCents=${deliveryFee}&fulfillment=${fulfillment}&cart=${encodeURIComponent(JSON.stringify(lines.map(l => ({ productId: l.productId, qty: l.qty }))))}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      const data = await res.json();
      if (!isCurrentOwner()) return;
      if (latestCouponCart.current !== cartKey) {
        setCouponError(locale === "en" ? "Your order changed. Apply the code again." : "Tu pedido cambió. Aplica el código otra vez.");
        return;
      }
      if (!res.ok || !data.valid) {
        setCoupon(null);
        const reservedId = pendingOrderId(data.pendingOrderId);
        if (userId && reservedId) {
          setPendingCouponOrder({ orderId: reservedId, userId, code });
          return;
        }
        setCouponError(data.reason || data.error || t("checkout.couponInvalid"));
        return;
      }
      setCoupon({ code: data.code, type: data.type as CouponType, value: Number(data.value) || 0, cartKey, ownerKey,
        ...(Number.isSafeInteger(data.discountCents) && data.discountCents >= 0 ? { discountCents: data.discountCents } : {}), gifts: Array.isArray(data.gifts) ? data.gifts : [], giftsFirstPurchaseOnly: data.giftsFirstPurchaseOnly === true });
    } catch {
      if (isCurrentOwner()) setCouponError(t("checkout.couponValidateError"));
    } finally {
      setCouponBusy(false);
    }
  }

  useLinkedPromotionCheckout({
    promotion, input: couponInput, appliedCode: applicableCoupon?.code,
    validationKey: JSON.stringify([couponCartKey, couponOwnerKey]),
    ready: phase === "form" && hasItems && !store.loading && !store.error && !authLoading && !busy,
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
    setCouponError("");
    setPendingCouponOrder(null);
  }

  async function placeOrder() {
    if (submitting.current || couponBusy || linkedPromotionPending) return;
    const recoveringAttempt = orderAttempt?.recoverable === true && orderAttempt.payload === serializedOrder;
    const currentDate = refreshDateLimit();
    if (!recoveringAttempt && !isPickupDateValid(pickupDate, currentDate)) {
      setError(t("ordering.dateLeadError", { date: minPickupDate(currentDate) }));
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
      if (!recoveringAttempt && !isPickupDateValid(pickupDate, requestDate)) throw new Error(t("ordering.dateLeadError", { date: minPickupDate(requestDate) }));
      markCheckoutAttemptSent(attempt.requestId, pickupDate);
      setOrderAttempt({ ...attempt, recoverable: true });
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...funnelHeaders() },
        body: JSON.stringify({ ...orderPayload, requestId: attempt.requestId }),
      });
      const data = await res.json();
      if (!res.ok) {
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
        throw new Error([data.error, data.detail].filter(Boolean).join(" · ") || t("checkout.createError"));
      }
      if (typeof data.orderId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.orderId)
        || !Number.isSafeInteger(data.totalCents) || data.totalCents < 0) throw new Error(t("checkout.createError"));
      rememberCheckoutOrder(data.orderId, cartIdentity);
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
      } else if (fulfillment === "pickup" && payment === "zelle") {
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
      setError((e as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const returnUrl =
    (typeof window !== "undefined" ? window.location.origin : "") +
    `/app/confirm?order=${order?.orderId ?? ""}`;

  return (
    <>
      {phase === "form" && <PromotionLinkNotice checkout applied={!!promotion.code && applicableCoupon?.code === promotion.code} busy={couponBusy || busy} reason={couponError || (pendingCouponOrderId ? t("checkout.couponReserved") : "")} onRemove={removeCoupon} onRetry={hasItems ? applyCoupon : undefined} loginHref={!user || isGuest ? (zelleOnly ? "/login?next=%2Fapp%2Forder" : "/login?next=%2Fapp%2Fcheckout") : undefined} />}
      <div className="checkout-heading quick-heading">
        <button
          onClick={() =>
            phase === "form" && quickStep > 0
              ? setQuickStep(0)
              : phase !== "form"
              ? router.push(`/app/confirm?order=${order?.orderId ?? ""}`)
              : router.push("/app")
          }
          className="btn"
          style={{
            width: 44,
            height: 44,
            flex: "none",
            display: "grid",
            placeItems: "center",
            border: "1px solid rgb(var(--ink-rgb) / .25)",
            background: "transparent",
            borderRadius: "var(--radius-control)",
            fontSize: 16,
          }}
          aria-label={t("common.back")}
        >
          <Icon name="arrowLeft" size={18} />
        </button>
        <h1 ref={stepHeading} tabIndex={-1} className="display" style={{ fontSize: 24, margin: 0, letterSpacing: "-.03em" }}>
          {phase === "pay" ? t("checkout.titlePay") : phase === "zelle" ? t("checkout.titleZelle") : zelleOnly ? (locale === "en" ? "Your order" : "Tu pedido") : t("checkout.title")}
        </h1>
      </div>

      <nav className="quick-progress" aria-label={locale === "en" ? "Order progress" : "Progreso del pedido"}>
        {(locale === "en" ? ["Products", "Your details", fulfillment === "delivery" ? "Confirmation" : zelleOnly ? "Zelle" : "Payment"] : ["Productos", "Tus datos", fulfillment === "delivery" ? "Confirmación" : zelleOnly ? "Zelle" : "Pago"]).map((label, index) => {
          const active = phase === "form" ? quickStep : 2;
          return <span key={label} aria-current={index === active ? "step" : undefined} className={index <= active ? "is-active" : ""}><b>{index < active ? "✓" : index + 1}</b>{label}</span>;
        })}
      </nav>
      <div ref={formPane} className="pane-2col checkout-form quick-order">

        {/* El resumen del pedido. Va primero en el HTML porque en un teléfono
            es lo que hay que ver al llegar; en un monitor el CSS lo manda a la
            columna de la derecha y lo deja fijo mientras se rellena el resto. */}
        <div className="pane-side">
        {phase === "form" && quickStep === 0 && <QuickOrderProducts />}
        {phase === "form" && quickStep === 1 && <button type="button" className="quick-edit" onClick={() => setQuickStep(0)}>{locale === "en" ? "← Edit products" : "← Editar productos"}</button>}
        <div className="card" style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 9, flex: "none" }}>
          {lines.map((l) => (
            <div key={l.productId} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
              <span>
                {nameFor(l.productId, l.name)} × {fmtQtyUnit(l.unit, l.qty, locale)}
              </span>
              {phase === "form" && <span style={{ fontWeight: 700 }}>{fmtCents(l.lineTotalCents)}</span>}
            </div>
          ))}
          <div style={{ borderTop: "1px dashed rgb(var(--ink-rgb) / .25)", paddingTop: 9, display: "flex", flexDirection: "column", gap: 6 }}>
            {phase === "form" && (deliveryFee > 0 || discountCents > 0) && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "rgb(var(--ink-rgb) / .7)" }}>
                <span>{t("checkout.subtotal")}</span>
                <span>{fmtCents(totalCents)}</span>
              </div>
            )}
            {phase === "form" && deliveryFee > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "rgb(var(--ink-rgb) / .7)" }}>
                <IconLabel name="truck" size={12}><span>{t("checkout.shipping")}</span></IconLabel>
                <span style={{ fontWeight: 700, color: "var(--ink)" }}>{fmtCents(deliveryFee)}</span>
              </div>
            )}
            {phase === "form" && applicableCoupon?.gifts?.map(gift => <div key={`gift-${gift.productId}`} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, color: "var(--brand-mahogany)" }}><span>{nameFor(gift.productId, gift.name)} × {gift.giftUnits} u · {applicableCoupon.giftsFirstPurchaseOnly ? (locale === "en" ? "First-purchase gift" : "Regalo de primera compra") : (locale === "en" ? "Free gift" : "Regalo")}</span><strong>{fmtCents(0)}</strong></div>)}
            {phase === "form" && discountCents > 0 && coupon && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--terracotta)" }}>
                <IconLabel name="tag" size={12}><span>{coupon.code}</span></IconLabel>
                <span style={{ fontWeight: 700 }}>−{fmtCents(discountCents)}</span>
              </div>
            )}
            {phase === "form" && cardFee > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "rgb(var(--ink-rgb) / .7)" }}>
                <IconLabel name="card" size={12}><span>{t("checkout.cardFee", { pct: store.cardFeePct })}</span></IconLabel>
                <span style={{ fontWeight: 700, color: "var(--ink)" }}>{fmtCents(cardFee)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15, fontWeight: 700 }}>
              <span>{t("common.total")}</span>
              <span style={{ color: "var(--terracotta)" }}>
                {fmtCents(order === null ? grandTotal : order.totalCents)}
              </span>
            </div>
          </div>
          {fulfillment === "delivery" && (
            <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--terracotta)", display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
              <IconLabel name="lock" size={12}>{t("checkout.noChargeNow")}</IconLabel>
            </div>
          )}
        </div>
        </div>

        {phase === "form" && deliveryWarning && <div className="card" style={{ padding: 16, border: "1px solid var(--terracotta)", display: "grid", gap: 10 }}>
          <p role="status" style={{ margin: 0 }}>{deliveryWarning}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {quickStep === 1 && <button type="button" className="btn" onClick={() => setQuickStep(0)}>{locale === "en" ? "Add medialunas" : "Añadir medialunas"}</button>}
            <button type="button" className="btn" onClick={() => chooseFulfillment("pickup")}>{locale === "en" ? "Choose pickup" : "Elegir pickup"}</button>
          </div>
        </div>}
        {phase === "form" && quickStep === 0 && <div className="quick-continue">
          {!productsReady && <p role="status">{storeClosed ? store.closedMessage : store.error ? t("ordering.unavailable") : !hasItems ? (locale === "en" ? "Add your medialunas to get started." : "Añade tus medialunas para comenzar.") : !ruleOk ? t("store.halfRule") : t("ordering.loading")}</p>}
          <button type="button" className="btn btn-terracotta" disabled={!productsReady} onClick={() => setQuickStep(1)}>{locale === "en" ? "Continue to my details →" : "Continuar con mis datos →"}</button>
          <small>{zelleOnly ? (locale === "en" ? "No account needed · Payment by Zelle" : "Sin crear cuenta · Pago por Zelle") : (locale === "en" ? "No account needed · Card or Zelle" : "Sin crear cuenta · Tarjeta o Zelle")}</small>
        </div>}
        <div className="pane-main" style={phase === "form" && quickStep === 0 ? { display: "none" } : undefined}>
        {phase === "form" ? (
          <>
            {storeClosed && (
              <div
                className="card"
                style={{ padding: "14px 16px", background: "var(--amber-bg, #fdf1d6)", border: "1px solid rgba(180,120,20,.3)", fontSize: 13, lineHeight: 1.5, color: "var(--ink)", flex: "none" }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}><IconLabel name="moon" size={14}>{t("store.closedTitle")}</IconLabel></div>
                {store.closedMessage}
              </div>
            )}
            {!ruleOk && (
              <div
                className="card"
                style={{ padding: "14px 16px", background: "var(--cream-alt)", border: "1px solid rgb(var(--accent-rgb) / .3)", fontSize: 13, lineHeight: 1.5, flex: "none" }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{t("store.completeTitle")}</div>
                {t("store.halfRule")}
              </div>
            )}
            <details className="quick-info"><summary>{locale === "en" ? "Pickup & delivery information" : "Información de retiro y delivery"}</summary><FulfillmentInfo store={store} locale={locale} zelleOnly={zelleOnly} /></details>
            {/* Fulfillment — one control with a selection that slides, instead
                of two separate boxes taking turns going dark. */}
            <div
              className="nac-seg"
              style={{ flex: "none", "--nac-seg-i": fulfillment === "delivery" ? 1 : 0 } as React.CSSProperties}
            >
              <span className="nac-seg-thumb" aria-hidden />
              <FulfillmentButton
                active={fulfillment === "pickup"}
                onClick={() => chooseFulfillment("pickup")}
                title={<IconLabel name="pin" size={13}>{t("checkout.pickupTitle")}</IconLabel>}
                sub={t("checkout.pickupSub")}
              />
              <FulfillmentButton
                active={fulfillment === "delivery"}
                onClick={() => chooseFulfillment("delivery")}
                title={<IconLabel name="truck" size={13}>{t("checkout.deliveryTitle")}</IconLabel>}
                sub={`${t("checkout.deliverySub")} · ${locale === "en" ? "Minimum" : "Mínimo"} ${MIN_DELIVERY_MEDIALUNAS} medialunas`}
              />
            </div>

            {/* Delivery is coordinated by staff; link pickups are confirmed when the receipt is accepted. */}
            <div style={{ flex: "none" }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 6 }}>
                {t("checkout.preferredDate")}
              </div>
              <input
                type="date"
                aria-label={t("checkout.preferredDate")}
                className="field"
                value={pickupDate}
                min={minDate}
                aria-invalid={!dateOk && !canRecoverAttempt}
                onChange={(e) => setPickupDate(e.target.value)}
              />
              <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 6 }}>
                {t("ordering.availableDatesNotice", { hours: MIN_LEAD_HOURS })}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 6 }}>
                {zelleOnly && fulfillment === "pickup"
                  ? (locale === "en" ? "We confirm this date when your receipt is accepted, subject to availability." : "Confirmamos esta fecha al aceptar el comprobante, sujeto a disponibilidad.")
                  : t("checkout.dateTentative")}
              </div>
              {displayedDateWarning && (
                <div style={{ marginTop: 6 }} role="status">
                  <div style={{ fontSize: 12, color: "var(--terracotta)", fontWeight: 600, lineHeight: 1.4 }}>
                    <IconLabel name="alert" size={12}>{displayedDateWarning}</IconLabel>
                  </div>
                  {/* Decir que no sin ofrecer un cuándo es perder al cliente.
                      Los primeros días que SÍ le caben, a un toque. */}
                  {otrosDias.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                      {otrosDias.map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setPickupDate(f)}
                          className="dia-chip"
                        >
                          {new Date(`${f}T12:00:00Z`).toLocaleDateString(locale === "en" ? "en-US" : "es-US", { weekday: "short", day: "numeric", month: "short" })}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <TimeSlotPicker value={timeSlot} onChange={setTimeSlot} locale={locale} />
            {fulfillment === "delivery" && (
              <>
                <DeliveryFields
                  key={deliveryOwner === null ? "unsigned" : `user:${deliveryOwner}`}
                  addr={addr} setAddr={setAddr} onAddressEdit={markAddressEdited}
                  phone={phone} setPhone={changePhone} showError={!addressOk}
                />
                {user && !isGuest && <label style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 12.5, color: "rgb(var(--ink-rgb) / .7)", flex: "none", cursor: "pointer" }}>
                  <input type="checkbox" checked={saveAddr} onChange={(e) => setSaveAddr(e.target.checked)} style={{ width: 16, height: 16, accentColor: "var(--terracotta)" }} />
                  {t("checkout.saveAddress")}
                </label>}
              </>
            )}

            {fulfillment === "pickup" && (
              <div className="nac-rise" style={{ flex: "none" }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 6 }}>
                  {t("checkout.phoneLabel")}
                </div>
                <input
                  type="tel"
                  aria-label={t("checkout.phoneLabel")}
                  autoComplete="tel"
                  className="field"
                  placeholder={t("common.phonePlaceholder")}
                  value={phone}
                  onChange={(e) => changePhone(e.target.value)}
                />
                <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 6 }}>
                  {t("checkout.phoneNote")}
                </div>
                {store.pickupPoints.length > 0 && (
                  <div style={{ fontSize: 11.5, color: "rgb(var(--ink-rgb) / .7)", marginTop: 8, background: "var(--cream-alt)", borderRadius: 10, padding: "8px 10px" }}>
                    <IconLabel name="pin" size={12}>{t("checkout.pickupPoints", { points: store.pickupPoints.join(" · ") })}</IconLabel>
                  </div>
                )}
              </div>
            )}

            <SmsConsent checked={smsConsent} onChange={setSmsConsent} locale={locale} />
            <p className="quick-hint">{t("checkout.emailUpdates")}</p>

            {(!user || isGuest) && <section className="card" style={{ padding: 16 }}>
              <h3>{locale === "en" ? "Your contact details" : "Tus datos de contacto"}</h3>
              <p>{locale === "en" ? "Order as a guest. We will email you a private link to your order." : "Compra como invitado. Te enviaremos un enlace privado para consultar tu pedido."}</p>
              <label>{locale === "en" ? "Name" : "Nombre"}<input className="field" autoComplete="name" maxLength={100} value={guestName} onChange={e => setGuestName(e.target.value)} /></label>
              <label>{locale === "en" ? "Email" : "Correo"}<input className="field" type="email" autoComplete="email" maxLength={254} value={guestEmail} onChange={e => setGuestEmail(e.target.value)} /></label>
              <p style={{ fontSize: 12 }}>{locale === "en" ? "Check your email address carefully: it gives you access to your order." : "Revisa bien el correo: allí recibirás el acceso al pedido."}</p>
              <a href={zelleOnly ? "/login?next=%2Fapp%2Forder" : "/login?next=%2Fapp%2Fcheckout"}>{locale === "en" ? "Already have an account? Sign in" : "¿Ya tienes cuenta? Inicia sesión"}</a>
            </section>}

            <details className="quick-info"><summary>{locale === "en" ? "Add a note (optional)" : "Añadir una nota (opcional)"}</summary><label style={{ display: "grid", gap: 6, fontSize: 14 }}>{locale === "en" ? "Order notes (optional)" : "Notas del pedido (opcional)"}
              <textarea className="field" maxLength={1000} value={notes} onChange={e => setNotes(e.target.value)} rows={2} />
            </label></details>
            {/* Payment — pickup pays now; delivery reserves and pays after we confirm the date */}
            {fulfillment === "pickup" && !zelleOnly ? (
              <>
                <SectionLabel style={{ flex: "none" }}>{t("checkout.payment")}</SectionLabel>
                {!zelleOnly && <PaymentRow active={payment === "card"} onClick={() => setPayment("card")} icon={<Icon name="card" size={19} />} label={t("checkout.card")} hint="Stripe" />}
                <PaymentRow active={payment === "zelle"} onClick={() => setPayment("zelle")} icon={<Icon name="bank" size={19} />} label="Zelle" hint={t("checkout.zelleHint")} />
                {payment === "zelle" && (
                  <div className="card" style={{ padding: "12px 14px", fontSize: 12.5, lineHeight: 1.5, background: "var(--cream-alt)", flex: "none" }}>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>{t("checkout.zellePayTo")}</div>
                    <div><IconLabel name="mail" size={13}><b>{store.zelleRecipient}</b></IconLabel></div>
                    <div style={{ color: "rgb(var(--ink-rgb) / .65)" }}>{t("checkout.zelleHolder", { name: store.zelleName })}</div>
                    <div style={{ marginTop: 6, color: "rgb(var(--ink-rgb) / .65)" }}>
                      {t("checkout.zelleNote")}
                    </div>
                  </div>
                )}
              </>
            ) : fulfillment === "pickup" ? (
              <p className="quick-hint">{locale === "en" ? "Next: Zelle instructions and receipt upload. We confirm your order after accepting the receipt." : "Siguiente: instrucciones de Zelle y foto del comprobante. Confirmamos el pedido al aceptar el comprobante."}</p>
            ) : (
              <div className="card" style={{ padding: "12px 14px", fontSize: 12.5, lineHeight: 1.5, background: "var(--cream-alt)", flex: "none" }}>
                <Icon name="truck" size={13} style={{ display: "inline-block", verticalAlign: "-2px", marginRight: 5 }} /><b>{t("checkout.reserveBold")}</b> {zelleOnly ? (locale === "en" ? "Payment by Zelle. We will send you the instructions after confirming your delivery." : "Pago por Zelle. Te enviaremos las instrucciones después de confirmar tu entrega.") : t(!user || isGuest ? "checkout.reserveGuestRest" : "checkout.reserveRest")}
              </div>
            )}

            {/* Optional fields stay available without interrupting the main flow. */}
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
            {canRecoverAttempt && <p className="quick-hint" role="status">{t("checkout.previousAttemptHint")}</p>}
            {!canSubmit && missing && !deliveryWarning && <p className="quick-hint" role="status">{missing}</p>}
            {error && <div role="alert" style={{ fontSize: 13, color: "var(--terracotta)", flex: "none" }}>{error}</div>}

            <div style={{ marginTop: "auto", paddingTop: 6, flex: "none" }}>
              <button
                onClick={placeOrder}
                className="btn btn-terracotta"
                disabled={busy || couponBusy || !canSubmit}
                style={{ width: "100%", padding: 16, fontSize: 15 }}
              >
                {busy
                  ? "..."
                  : canRecoverAttempt
                  ? t("checkout.checkPreviousAttempt")
                  : storeClosed
                  ? t("checkout.storeClosed")
                  : fulfillment === "delivery"
                  ? t("checkout.reserveOrder")
                  : payment === "zelle"
                  ? t("checkout.continueZelle")
                  : t("checkout.payTotal", { total: fmtCents(grandTotal) })}
              </button>
              <div style={{ textAlign: "center", fontSize: 11, color: "var(--text-faint)", marginTop: 7 }}>
                <IconLabel name="calendar" size={12}>{zelleOnly && fulfillment === "pickup" ? (locale === "en" ? "Confirmation after receipt acceptance" : "Confirmación al aceptar el comprobante") : t("checkout.tentativeNote")}</IconLabel>
              </div>
            </div>
          </>
        ) : phase === "pay" ? (
          order && order.clientSecret && (
            <div style={{ flex: "none", marginTop: 4 }}>
              <StripePayment
                clientSecret={order.clientSecret}
                totalCents={order.totalCents}
                returnUrl={returnUrl}
                onSuccess={() => {
                  clearCheckoutAttempt();
                  clearOrderedCart(order.orderId);
                  router.push(`/app/confirm?order=${order.orderId}`);
                }}
              />
            </div>
          )
        ) : (
          order && (
            <ZelleProof
              orderId={order.orderId}
              orderNum={order.orderNum}
              totalCents={order.totalCents}
              onDone={() => {
                clearCheckoutAttempt();
                clearOrderedCart(order.orderId);
                router.push(`/app/confirm?order=${order.orderId}`);
              }}
            />
          )
        )}
        </div>
      </div>
    </>
  );
}

function FulfillmentButton({ active, onClick, title, sub }: { active: boolean; onClick: () => void; title: React.ReactNode; sub: string }) {
  return (
    <button
      onClick={onClick}
      // No background of its own: the sliding thumb behind it is the selection,
      // and an opaque one here would simply cover it up.
      className="nac-seg-item"
      aria-pressed={active}
      style={{
        borderRadius: 12,
        padding: 13,
        textAlign: "center",
        fontSize: 12.5,
        fontWeight: 700,
        color: active ? "var(--cream)" : "rgb(var(--ink-rgb) / .7)",
      }}
    >
      {title}
      <div style={{ fontWeight: 400, fontSize: 10.5, opacity: 0.75, marginTop: 2 }}>{sub}</div>
    </button>
  );
}

function ZelleProof({
  orderId,
  orderNum,
  totalCents,
  onDone,
}: {
  orderId: string;
  orderNum: string;
  totalCents: number;
  onDone: () => void;
}) {
  const uploadProof = useZelleUpload();
  const store = useStoreConfig();
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function pick(f: File | null) {
    setError("");
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setError(t("checkout.zelleImageOnly"));
      return;
    }
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      await uploadProof(orderId, file);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
      <div className="card" style={{ padding: "16px 18px", background: "var(--cream-alt)", flex: "none" }}>
        <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 8 }}>{t("checkout.zellePayAmount", { total: fmtCents(totalCents) })}</div>
        <div style={{ fontSize: 13, lineHeight: 1.6 }}>
          <div><IconLabel name="mail" size={13}>{t("checkout.zelleRecipient")} <b>{store.zelleRecipient}</b></IconLabel></div>
          <div><IconLabel name="user" size={13}>{t("checkout.zelleHolderLine", { name: store.zelleName })}</IconLabel></div>
          <div><IconLabel name="bookmark" size={13}>{t("pay.reference")} <b>{orderNum}</b></IconLabel></div>
          <button type="button" className="btn" style={{ marginTop: 8, padding: 10, border: "1px solid currentColor", background: "transparent" }} onClick={async () => { try { await navigator.clipboard.writeText(store.zelleRecipient); setCopied(true); } catch { setError(locale === "en" ? "Copy the recipient shown above." : "Copia el destinatario que aparece arriba."); } }}>{copied ? (locale === "en" ? "Copied" : "Copiado") : (locale === "en" ? "Copy Zelle recipient" : "Copiar destinatario de Zelle")}</button>
          <p style={{ fontSize: 14 }}>{locale === "en" ? "Upload the full confirmation showing the recipient, amount, date and confirmation number." : "Sube la confirmación completa: destinatario, importe, fecha y número de confirmación."}</p>
        </div>
        <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 8 }}>
          {t("checkout.zelleRefNote")}
        </div>
      </div>

      <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none" }}>
        {t("checkout.uploadProofLabel")}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => pick(e.target.files?.[0] ?? null)}
      />

      {preview ? (
        <div style={{ flex: "none" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt={t("common.proofAlt")} style={{ width: "100%", borderRadius: 14, maxHeight: 260, objectFit: "cover", border: "1px solid rgb(var(--ink-rgb) / .15)" }} />
          <button onClick={() => inputRef.current?.click()} className="btn" style={{ marginTop: 8, background: "transparent", border: "1px solid rgb(var(--ink-rgb) / .25)", padding: "8px 14px", fontSize: 12.5 }}>
            {t("checkout.changeImage")}
          </button>
        </div>
      ) : (
        <button
          onClick={() => inputRef.current?.click()}
          className="btn"
          style={{ flex: "none", border: "2px dashed rgb(var(--ink-rgb) / .3)", background: "#fff", borderRadius: 14, padding: 22, fontSize: 13.5, color: "rgb(var(--ink-rgb) / .7)" }}
        >
          <IconLabel name="paperclip" size={13}>{t("checkout.pickPhoto")}</IconLabel>
        </button>
      )}

      {error && <div style={{ fontSize: 13, color: "var(--terracotta)", flex: "none" }}>{error}</div>}

      <GuestOrderNotice orderId={orderId} />

      <div style={{ marginTop: "auto", paddingTop: 6, flex: "none" }}>
        <button
          onClick={upload}
          className="btn btn-terracotta"
          disabled={busy || !file}
          style={{ width: "100%", padding: 16, fontSize: 15 }}
        >
          {busy ? t("orders.uploading") : t("common.sendProof")}
        </button>
        <button
          onClick={onDone}
          className="btn"
          style={{ width: "100%", padding: 12, fontSize: 12.5, background: "transparent", color: "var(--text-faint)", marginTop: 6 }}
        >
          {t("checkout.uploadLater")}
        </button>
      </div>
    </div>
  );
}

function PaymentRow({ active, onClick, icon, label, hint }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; hint: string }) {
  return (
    <button
      onClick={onClick}
      className="btn"
      style={{
        background: "#fff",
        border: `2px solid ${active ? "var(--terracotta)" : "var(--line)"}`,
        borderRadius: 14,
        padding: "13px 16px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        fontSize: 13.5,
        flex: "none",
        color: active ? "var(--terracotta)" : "var(--ink)",
      }}
    >
      <span style={{ display: "flex" }}>{icon}</span>
      <span style={{ flex: 1, fontWeight: 600, textAlign: "left", color: "var(--ink)" }}>{label}</span>
      <span style={{ fontSize: 11.5, color: "var(--text-faint)" }}>{hint}</span>
    </button>
  );
}

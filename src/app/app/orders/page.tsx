"use client";
import OrderWhatsAppButton from "@/components/portal/OrderWhatsAppButton";

import ZelleOrderStatus from "@/components/portal/ZelleOrderStatus";
import ZelleInstructions from "@/components/portal/ZelleInstructions";
import { zelleOrderConfirmed } from "@/lib/zelleConfirmation";

import { effectiveTimeSlot, timeSlotLabel } from '@/lib/serviceSchedule';
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useCart, type CartQty } from "@/context/CartContext";
import { useI18n } from "@/context/I18nContext";
import { describeItems, fmtCents, formatAddress, formatOrderDate } from "@/lib/format";
import { liveTrackingEnabled } from "@/lib/maps";
import { useInvoiceSync } from "@/components/portal/useInvoiceSync";
import { useZelleUpload } from "@/components/portal/useZelleUpload";
import OrderJourney from "@/components/portal/OrderJourney";
import Chip from "@/components/ui/Chip";
import Icon, { IconLabel } from "@/components/ui/Icon";
import { SkeletonCard } from "@/components/ui/Skeleton";
import PageHeader from "@/components/ui/PageHeader";
import { needsAction } from "@/lib/orderState";
import type { Fulfillment, Order } from "@/lib/types";

// Maps pull in @googlemaps/js-api-loader — load only when a delivery is being tracked.
const LiveDeliveryMap = dynamic(() => import("@/components/portal/LiveDeliveryMap"), {
  ssr: false,
  loading: () => <div className="skeleton" style={{ height: 180, borderRadius: 14, marginTop: 8 }} />,
});

export default function OrdersPage() {
  const { user } = useAuth();
  const { setCart } = useCart();
  const { locale, t } = useI18n();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const invoiceSync = useInvoiceSync(orders);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const focusedOrderHash = useRef("");

  useEffect(() => {
    if (!user) return;
    // No orderBy → avoids a composite index; we sort client-side by createdAt.
    const q = query(collection(db, "orders"), where("userId", "==", user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
          .sort((a, b) => b.createdAt - a.createdAt);
        setOrders(list);
        setError("");
        setLoading(false);
      },
      (err) => {
        console.error("[orders] listener failed", err);
        setError(t("orders.error"));
        setLoading(false);
      }
    );
    return unsub;
  }, [user, t]);

  useEffect(() => {
    // The reservation link can arrive before Firestore renders its order card.
    // Focus it once; subsequent live payment updates must not steal focus.
    const focusLinkedOrder = () => {
      const hash = window.location.hash;
      if (loading || !/^#order-[a-zA-Z0-9_-]{1,128}$/.test(hash) || focusedOrderHash.current === hash) return;
      const card = document.getElementById(hash.slice(1));
      if (!card) return;
      card.scrollIntoView?.({ block: "start" });
      card.focus({ preventScroll: true });
      focusedOrderHash.current = hash;
    };
    focusLinkedOrder();
    const onHashChange = () => { focusedOrderHash.current = ""; focusLinkedOrder(); };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [orders, loading]);

  const active = orders.filter((o) => o.status < 4);
  const toPay = active.filter(needsAction);
  const inProgress = active.filter((o) => !needsAction(o));
  const past = orders.filter((o) => o.status === 4);

  function repeat(o: Order) {
    const qty: CartQty = { cf: 0, cz: 0, dl: 0, jq: 0 };
    for (const i of o.items) qty[i.productId] = (qty[i.productId] || 0) + i.qty;
    setCart(qty);
    router.push("/app/checkout");
  }

  return (
    <>
      <PageHeader eyebrow={t("orders.eyebrow")} title={t("orders.title")} />
      {/* Una lista de texto no se ensancha: una línea de 1200px se lee peor
          que una de 720. En un monitor, columna centrada. */}
      <div className="pane-narrow" style={{ padding: "6px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        {error && (
          <div className="card" style={{ padding: "12px 16px", flex: "none", background: "var(--cream-alt)", fontSize: 13, color: "var(--terracotta)" }}>
            <IconLabel name="alert" size={13}>{error}</IconLabel>
          </div>
        )}
        {invoiceSync.failed && <p role="status" style={{ fontSize: 13, color: "var(--terracotta)" }}>
          {locale === "en" ? "We couldn't update your invoice status. We'll try again automatically." : "No pudimos actualizar el estado de tu factura. Volveremos a intentarlo automáticamente."}
        </p>}
        {loading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <SkeletonCard height={150} />
            <SkeletonCard height={150} />
          </div>
        ) : (
          <>
            {active.length === 0 ? (
              <div style={{ textAlign: "center", padding: "26px 20px", color: "var(--text-faint)", fontSize: 13.5, flex: "none" }}>
                {t("orders.emptyActive")}
                <br />
                <span onClick={() => router.push("/app")} style={{ color: "var(--terracotta)", fontWeight: 700, cursor: "pointer" }}>
                  {t("orders.emptyCta")}
                </span>
              </div>
            ) : (
              <>
                {toPay.length > 0 && (
                  <>
                    <GroupLabel icon={<Icon name="lock" size={13} stroke={2.2} color="var(--terracotta)" />} count={toPay.length}>
                      {t("orders.needAction")}
                    </GroupLabel>
                    {toPay.map((o) => <ActiveOrderCard key={o.id} order={o} />)}
                  </>
                )}
                {inProgress.length > 0 && (
                  <>
                    <GroupLabel count={inProgress.length}>{t("orders.active")}</GroupLabel>
                    {inProgress.map((o) => <ActiveOrderCard key={o.id} order={o} />)}
                  </>
                )}
              </>
            )}

            {past.length > 0 && (
              <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none", marginTop: 4 }}>
                {t("orders.past")}
              </div>
            )}
            {past.map((o) => (
              <div key={o.id} id={`order-${o.id}`} tabIndex={-1} className="card" style={{ padding: "15px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, flex: "none", scrollMarginTop: 16 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                    {o.orderNum} · {formatOrderDate(o.createdAt, locale)}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-faint)", marginTop: 2 }}>
                    {describeItems(o.items, locale)} · {fmtCents(o.totalCents)}
                  </div>
                </div>
                <button
                  onClick={() => repeat(o)}
                  className="btn"
                  style={{ border: "1px solid var(--terracotta)", background: "transparent", color: "var(--terracotta)", padding: "8px 14px", fontSize: 12 }}
                >
                  {t("orders.repeat")}
                </button>
                <OrderWhatsAppButton orderNum={o.orderNum} compact />
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}

/** Live driver tracking shown to the customer while an order is "En camino". */
function DeliveryTracker({ order }: { order: Order }) {
  const { t } = useI18n();
  const [driver, setDriver] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, "driverLocations", order.id), (snap) => {
      const d = snap.data();
      if (d && d.active && typeof d.lat === "number" && typeof d.lng === "number") {
        setDriver({ lat: d.lat, lng: d.lng });
      } else {
        setDriver(null);
      }
    });
    return unsub;
  }, [order.id]);

  if (!liveTrackingEnabled()) return null;

  const a = order.address;
  const dest = a && a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : null;

  return (
    <>
      <LiveDeliveryMap driver={driver} destination={dest} />
      <div style={{ fontSize: 11, opacity: 0.75, marginTop: 6 }}>
        {driver ? <IconLabel name="truck" size={12}>{t("orders.trackLive")}</IconLabel> : t("orders.trackWaiting")}
      </div>
    </>
  );
}

function ActiveOrderCard({ order: o }: { order: Order }) {
  const { locale, t } = useI18n();
  const fulfillment = o.fulfillment as Fulfillment;
  return (
    <div id={`order-${o.id}`} tabIndex={-1} style={{ background: "var(--ink)", color: "var(--cream)", borderRadius: 20, padding: "18px 20px", flex: "none", scrollMarginTop: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--gold)" }}>
          {t("orders.orderLabel")} {o.orderNum} · {fulfillment === "delivery" ? "delivery" : "pickup"}
        </span>
        <span style={{ fontSize: 11.5, opacity: 0.7 }}>{formatOrderDate(o.createdAt, locale)}</span>
      </div>
      <div style={{ fontWeight: 700, fontSize: 14.5, margin: "9px 0 16px" }}>{describeItems(o.items, locale)}</div>
      {o.cancelledAt ? null : <OrderJourney order={o} />}
      {o.confirmedDate ? (
        <div style={{ fontSize: 11.5, opacity: 0.9, marginTop: 8, color: "var(--gold)", fontWeight: 700 }}>{t("orders.dateConfirmed", { date: o.confirmedDate })}</div>
      ) : o.pickupDate ? (
        <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 8 }}>{t("orders.datePreferred", { date: o.pickupDate })}</div>
      ) : null}
      <div style={{ fontSize: 12, fontWeight: 700, marginTop: 8 }}>{timeSlotLabel(effectiveTimeSlot(o), locale)}{o.confirmedTimeSlot ? (locale === 'en' ? ' · agreed' : ' · acordada') : effectiveTimeSlot(o) ? (locale === 'en' ? ' · preferred' : ' · preferida') : ''}</div>
      {fulfillment === "delivery" && o.address && (
        <div style={{ fontSize: 11.5, opacity: 0.75, marginTop: 8 }}><IconLabel name="pin" size={12}>{formatAddress(o.address)}</IconLabel></div>
      )}
      {fulfillment === "delivery" && o.status === 3 && <DeliveryTracker order={o} />}

      {/* Payment status / action — visually distinct per state */}
      {o.cancelledAt ? (
        <ChipRow><Chip dark tone="gray" icon={<Icon name="x" size={13} stroke={2.4} />}>{t("orders.cancelled")}</Chip></ChipRow>
      ) : o.paymentStatus === "paid" ? (
        <ChipRow><Chip dark tone="green" icon={<Icon name="check" size={13} stroke={2.4} />}>{t("orders.paidConfirmed")}</Chip></ChipRow>
      ) : o.checkoutMode === "zelle-link" && o.zelleProofUrl ? (
        <><ZelleOrderStatus order={o} />
          {!zelleOrderConfirmed(o) && <Link href={`/app/pay?order=${o.id}`} style={{ display: "block", marginTop: 10, textDecoration: "underline", fontSize: 14 }}>{locale === "en" ? "Upload a clearer receipt" : "Subir un comprobante más claro"}</Link>}
        </>
      ) : fulfillment === "delivery" ? (
        !o.confirmedDate ? (
          <div style={{ marginTop: 10 }}>
            <Chip dark tone="amber" icon={<Icon name="lock" size={12} stroke={2.2} />}>{t("orders.reserved")}</Chip>
            <div style={{ fontSize: 11.5, opacity: 0.7, marginTop: 6 }}>
              {t("orders.reservedNote")}
            </div>
          </div>
        ) : o.paymentMethod === "zelle" && o.zelleProofUrl ? (
          <ChipRow><Chip dark tone="blue" icon={<Icon name="bank" size={13} stroke={2} />}>{t("orders.proofReceived")}</Chip></ChipRow>
        ) : o.paymentMethod === "zelle" ? (
          <ZellePending order={o} />
        ) : (
          <PayNowLink id={o.id} totalCents={o.totalCents} />
        )
      ) : o.paymentMethod === "zelle" && o.zelleProofUrl ? (
        <ChipRow><Chip dark tone="blue" icon={<Icon name="bank" size={13} stroke={2} />}>{t("orders.proofReceived")}</Chip></ChipRow>
      ) : o.paymentMethod === "zelle" ? (
        <ZellePending order={o} />
      ) : (
        // Pickup with an unfinished online payment — let them complete it.
        <PayNowLink id={o.id} totalCents={o.totalCents} />
      )}
      <OrderWhatsAppButton orderNum={o.orderNum} dark />
    </div>
  );
}

function ChipRow({ children }: { children: React.ReactNode }) {
  return <div style={{ marginTop: 10 }}>{children}</div>;
}

/** Section header for a group of orders, with an optional icon and a count pill. */
function GroupLabel({ children, count, icon }: { children: React.ReactNode; count?: number; icon?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 4, flex: "none" }}>
      {icon}
      <span className="section-label">{children}</span>
      {count != null && (
        <span style={{ background: "var(--cream-alt)", color: "var(--terracotta)", borderRadius: 999, fontSize: 11, fontWeight: 700, padding: "1px 8px" }}>
          {count}
        </span>
      )}
    </div>
  );
}

function PayNowLink({ id, totalCents }: { id: string; totalCents: number }) {
  const { t } = useI18n();
  return (
    <Link
      href={`/app/pay?order=${id}`}
      style={{ display: "block", textAlign: "center", background: "var(--terracotta)", color: "var(--cream)", padding: "11px", fontSize: 13, fontWeight: 700, borderRadius: 12, marginTop: 10 }}
    >
      <IconLabel name="card" size={13}>{t("orders.payNow", { total: fmtCents(totalCents) })}</IconLabel>
    </Link>
  );
}

/** Zelle payment status + inline receipt upload for a pending order. */
function ZellePending({ order: o }: { order: Order }) {
  const { t } = useI18n();
  const uploadProof = useZelleUpload();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function onFile(f: File | null) {
    if (!f) return;
    setBusy(true);
    setError("");
    try {
      await uploadProof(o.id, f);
      // onSnapshot refreshes the card with zelleProofUrl set.
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (o.zelleProofUrl) {
    return (
      <div style={{ fontSize: 11.5, opacity: 0.8, marginTop: 8 }}>
        <IconLabel name="bank" size={12}>{t("orders.zelleProofReceived")}</IconLabel>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 16, padding: "14px", borderRadius: 16, background: "var(--cream-alt)", color: "var(--ink)", display: "grid", gap: 12 }} aria-label={t("orders.zelleUpload")}>
      <div style={{ borderLeft: "4px solid var(--maroon)", paddingLeft: 12 }}>
        <strong style={{ display: "block", fontSize: 15 }}>{t("orders.zelleUpload")}</strong>
        <p style={{ margin: "6px 0 0", fontSize: 13, lineHeight: 1.55 }}>
          {t("orders.zelleProofReceived") !== "" && (o.locale === "en"
            ? "Your order is saved, but Zelle payment is pending. Use the recipient details below. If you've already paid, do not send another transfer."
            : "Tu pedido está registrado, pero el pago por Zelle está pendiente. Utiliza los datos de abajo. Si ya pagaste, no vuelvas a transferir.")}
        </p>
      </div>
      <ZelleInstructions orderNum={o.orderNum} totalCents={o.totalCents} />
      <div style={{ display: "grid", gap: 8, border: "2px solid var(--maroon)", borderRadius: 12, padding: 14 }}>
        <strong style={{ fontSize: 16 }}>{o.locale === "en" ? "2 · Upload your Zelle receipt" : "2 · Sube tu comprobante de Zelle"}</strong>
        <p style={{ margin: 0, lineHeight: 1.5, fontSize: 13 }}>{o.locale === "en" ? "After transferring, upload a screenshot showing the recipient, amount, date and confirmation number." : "Después de transferir, adjunta una captura donde se vea el destinatario, importe, fecha y número de confirmación."}</p>
        <input ref={inputRef} type="file" accept="image/*" aria-label={o.locale === "en" ? "Zelle receipt photo" : "Foto del comprobante de Zelle"} style={{ width: "100%", fontSize: 13 }} disabled={busy} onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="btn"
          disabled={busy}
          style={{ width: "100%", minHeight: 52, background: "var(--maroon)", color: "var(--cream)", padding: "12px 14px", fontSize: 15, fontWeight: 700 }}
        >
          {busy ? t("orders.uploading") : o.locale === "en" ? "Choose photo and upload receipt" : "Elegir foto y subir comprobante"}
        </button>
        <small style={{ fontSize: 12, lineHeight: 1.5 }}>{o.locale === "en" ? "Uploading a receipt does not confirm bank payment. We will verify it." : "Subir el comprobante no confirma el ingreso. Lo verificaremos en el banco."}</small>
        {error && <div role="alert" style={{ fontSize: 12, color: "var(--terracotta)" }}>{error}</div>}
      </div>
    </div>
  );
}



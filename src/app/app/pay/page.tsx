"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { zelleOrderConfirmed } from "@/lib/zelleConfirmation";
import ZelleOrderStatus from "@/components/portal/ZelleOrderStatus";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import { useStoreConfig } from "@/components/useStoreConfig";
import { useZelleUpload } from "@/components/portal/useZelleUpload";
import { fmtCents } from "@/lib/format";
import type { Order } from "@/lib/types";
import Icon, { IconLabel } from "@/components/ui/Icon";
import styles from "./payment.module.css";

// Stripe SDK (~heavy) loads only when the card step is reached.
const StripePayment = dynamic(() => import("@/components/portal/StripePayment"), {
  ssr: false,
  loading: () => <div className="skeleton" style={{ height: 180, borderRadius: 14 }} />,
});

type PaymentScope = { orderId: string | null; controller: AbortController; busy: boolean };

function PayInner() {
  const params = useSearchParams();
  const orderId = params.get("order");
  const router = useRouter();
  const { getToken } = useAuth();
  const { t, locale } = useI18n();
  const store = useStoreConfig();
  const uploadProof = useZelleUpload();

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [readFailed, setReadFailed] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);
  const [phase, setPhase] = useState<"choose" | "card" | "zelle">("choose");
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // A query-only navigation can keep this component mounted. Every asynchronous
  // completion must still belong to the same loaded order and request scope.
  const paymentScope = useRef<PaymentScope | null>(null);
  const visibleOrderId = useRef(orderId);
  visibleOrderId.current = orderId;
  const isCurrent = useCallback((scope: PaymentScope) =>
    paymentScope.current === scope && visibleOrderId.current === scope.orderId && !scope.controller.signal.aborted, []);

  useEffect(() => {
    const scope: PaymentScope = { orderId, controller: new AbortController(), busy: false };
    paymentScope.current = scope;
    const close = () => {
      scope.controller.abort();
      if (paymentScope.current === scope) paymentScope.current = null;
    };
    setLoading(true);
    setReadFailed(false);
    setOrder(null);
    setPhase("choose");
    setClientSecret(null);
    setError("");
    setFile(null);
    setPreview(null);
    setBusy(false);
    if (!orderId || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
      setLoading(false);
      return close;
    }
    getDoc(doc(db, "orders", orderId))
      .then((snap) => {
        if (!isCurrent(scope)) return;
        if (snap.exists()) {
          const found = { ...(snap.data() as Omit<Order, "id">), id: snap.id };
          setOrder(found);
          if (found.checkoutMode === "zelle-link") setPhase("zelle");
        }
      })
      .catch(() => { if (isCurrent(scope)) setReadFailed(true); })
      .finally(() => { if (isCurrent(scope)) setLoading(false); });
    return close;
  }, [orderId, readAttempt, isCurrent]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function payWith(method: "card" | "zelle") {
    const scope = paymentScope.current;
    if (!orderId || order?.id !== orderId || !scope || scope.orderId !== orderId || !isCurrent(scope) || scope.busy) return;
    scope.busy = true;
    setBusy(true);
    setError("");
    try {
      const token = await getToken();
      if (!isCurrent(scope)) return;
      if (!token) throw new Error(t("common.sessionExpired"));
      const res = await fetch("/api/orders/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId, method }),
        signal: scope.controller.signal,
      });
      const data = await res.json();
      if (!isCurrent(scope)) return;
      if (!res.ok) throw new Error([data.error, data.detail].filter(Boolean).join(" · ") || t("pay.startError"));
      if (data.alreadyPaid) {
        router.push(`/app/confirm?order=${encodeURIComponent(orderId)}`);
        return;
      }
      if (!Number.isSafeInteger(data.totalCents) || data.totalCents < 0 ||
        !Number.isSafeInteger(data.cardFeeCents) || data.cardFeeCents < 0 ||
        (method === "card" && !data.clientSecret)) throw new Error(t("pay.startError"));
      setOrder(current => current?.id === orderId ? {
        ...current, paymentMethod: method, totalCents: data.totalCents, cardFeeCents: data.cardFeeCents,
      } : current);
      if (method === "card") {
        setClientSecret(data.clientSecret);
        setPhase("card");
      } else {
        setPhase("zelle");
      }
    } catch (e) {
      if (isCurrent(scope)) setError((e as Error).message);
    } finally {
      scope.busy = false;
      if (isCurrent(scope)) setBusy(false);
    }
  }

  async function sendProof() {
    const scope = paymentScope.current;
    if (!orderId || order?.id !== orderId || !file || !scope || scope.orderId !== orderId || !isCurrent(scope) || scope.busy) return;
    scope.busy = true;
    setBusy(true);
    setError("");
    try {
      await uploadProof(orderId, file);
      // Firebase's upload helper is not cancellable. It may finish for the
      // original order, but must not navigate or update a different order.
      if (isCurrent(scope)) router.push(`/app/orders`);
    } catch (e) {
      if (isCurrent(scope)) setError((e as Error).message);
    } finally {
      scope.busy = false;
      if (isCurrent(scope)) setBusy(false);
    }
  }

  const wrap = (children: React.ReactNode, actions?: React.ReactNode) => (
    <div className={styles.page}>
      <div className={styles.content}>
        <div className="display" style={{ fontSize: 22 }}>{t("pay.title")}</div>
        {children}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  );

  if (loading) return <div style={{ flex: 1, display: "grid", placeItems: "center" }}><div className="spinner" /></div>;
  if (readFailed) return wrap(<><p role="alert">{t("pay.loadError")}</p><button className="btn" onClick={() => setReadAttempt(value => value + 1)}>{t("pay.retry")}</button></>);
  if (!order) return wrap(<p style={{ color: "var(--text-faint)" }}>{t("pay.notFound")} <Link href="/app/orders" style={{ color: "var(--terracotta)", fontWeight: 700 }}>{t("common.myOrders")}</Link></p>);

  if (order.cancelledAt || order.paymentStatus === "refunded") return wrap(<p>{locale === "en" ? "This order is closed." : "Este pedido está cerrado."}</p>);
  if (zelleOrderConfirmed(order)) return wrap(<><ZelleOrderStatus order={order} /><Link href="/app/orders">{t("common.myOrders")}</Link></>);
  if (order.paymentStatus === "paid") {
    return wrap(
      <div style={{ textAlign: "center", padding: 20 }}>
        <div style={{ color: "var(--terracotta)" }}><Icon name="check" size={40} stroke={2.2} /></div>
        <p style={{ color: "rgb(var(--ink-rgb) / .7)" }}>{t("pay.alreadyPaid")}</p>
        <Link href="/app/orders" className="btn btn-primary" style={{ padding: "12px 24px", fontSize: 14 }}>{t("common.myOrders")}</Link>
      </div>
    );
  }

  if (order.fulfillment === "delivery" && !order.confirmedDate) {
    return wrap(
      <div style={{ textAlign: "center", padding: 20 }}>
        <div style={{ color: "var(--terracotta)" }}><Icon name="truck" size={40} /></div>
        <p style={{ color: "rgb(var(--ink-rgb) / .7)" }}>{t("pay.reservedGuard")}</p>
        <Link href="/app/orders" className="btn btn-primary" style={{ padding: "12px 24px", fontSize: 14 }}>{t("common.myOrders")}</Link>
      </div>
    );
  }

  const renderedScope = paymentScope.current;
  return wrap(
    <>
      <div className="card" style={{ padding: "14px 18px", flex: "none" }}>
        <div style={{ fontWeight: 700 }}>{order.orderNum}</div>
        {(order.confirmedDate || order.pickupDate) && (
          <div style={{ fontSize: 13, color: "rgb(var(--ink-rgb) / .65)", marginTop: 2 }}>
            <Icon name="calendar" size={13} style={{ display: "inline-block", verticalAlign: "-2px", marginRight: 5 }} />{order.confirmedDate ? t("pay.dateConfirmed", { kind: order.fulfillment === "delivery" ? t("pay.delivery") : t("pay.pickup"), date: order.confirmedDate }) : t("pay.datePreferred", { date: order.pickupDate ?? "" })}
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, fontWeight: 700 }}>
          <span>{t("common.total")}</span><span style={{ color: "var(--terracotta)" }}>{fmtCents(order.totalCents)}</span>
        </div>
        {order.deliveryFeeCents > 0 && (
          <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 3 }}>{t("pay.includesShipping", { fee: fmtCents(order.deliveryFeeCents) })}</div>
        )}
      </div>

      {error && phase !== "zelle" && <div role="alert" style={{ fontSize: 13, color: "var(--terracotta)", flex: "none" }}>{error}</div>}

      {phase === "choose" && order.checkoutMode !== "zelle-link" && (
        <>
          <button onClick={() => payWith("card")} disabled={busy} className="btn btn-terracotta" style={{ padding: 16, fontSize: 15 }}>
            <IconLabel name="card" size={14}>{t("pay.payCard")}</IconLabel>
            {store.cardFeePct > 0 && (
              <span style={{ display: "block", fontSize: 11, fontWeight: 600, opacity: 0.85, marginTop: 2 }}>
                {t("pay.cardFeeNote", { pct: store.cardFeePct })}
              </span>
            )}
          </button>
          <button onClick={() => payWith("zelle")} disabled={busy} className="btn" style={{ padding: 16, fontSize: 15, background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", fontWeight: 700 }}>
            <IconLabel name="bank" size={14}>{t("pay.payZelle")}</IconLabel>
          </button>
        </>
      )}

      {phase === "card" && clientSecret && (
        <>
          <StripePayment
            clientSecret={clientSecret}
            totalCents={order.totalCents}
            returnUrl={(typeof window !== "undefined" ? window.location.origin : "") + `/app/confirm?order=${order.id}`}
            onSuccess={() => { if (renderedScope && isCurrent(renderedScope)) router.push(`/app/confirm?order=${order.id}`); }}
          />
          {order.checkoutMode !== "zelle-link" && <ChangeMethod onClick={() => { setPhase("choose"); setError(""); }} />}
        </>
      )}

      {order.checkoutMode === "zelle-link" && order.zelleProofUrl && <ZelleOrderStatus order={order} />}
      {phase === "zelle" && (
        <>
          <div className="card" style={{ padding: "14px 16px", background: "var(--cream-alt)", flex: "none", fontSize: 13, lineHeight: 1.6 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>{t("pay.zelleTo", { total: fmtCents(order.totalCents) })}</div>
            <div><IconLabel name="mail" size={13}><b>{store.zelleRecipient}</b></IconLabel></div>
            <div><IconLabel name="user" size={13}>{store.zelleName}</IconLabel></div>
            <div><IconLabel name="bookmark" size={13}>{t("pay.reference")} <b>{order.orderNum}</b></IconLabel></div>
            <p style={{ fontSize: 14 }}>{locale === "en" ? "Upload the full confirmation showing the recipient, amount, date and confirmation number." : "Sube la confirmación completa: destinatario, importe, fecha y número de confirmación."}</p>
          </div>
          <input ref={fileRef} type="file" accept="image/*" disabled={busy} style={{ display: "none" }} onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f || busy) return;
            if (!f.type.startsWith("image/")) { setError(t("checkout.zelleImageOnly")); return; }
            setError(""); setFile(f); setPreview(URL.createObjectURL(f));
          }} />
          {preview ? (
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt={t("common.proofAlt")} className={styles.preview} />
              <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={`btn ${styles.changeImage}`}>
                {t("checkout.changeImage")}
              </button>
            </div>
          ) : (
            <button onClick={() => fileRef.current?.click()} className="btn" style={{ flex: "none", border: "2px dashed rgb(var(--ink-rgb) / .3)", background: "#fff", borderRadius: 14, padding: 22, fontSize: 13.5, color: "rgb(var(--ink-rgb) / .7)" }}>
              <IconLabel name="paperclip" size={14}>{t("pay.uploadProof")}</IconLabel>
            </button>
          )}
        </>
      )}
    </>,
    phase === "zelle" ? <>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <button type="button" onClick={sendProof} disabled={busy || !file} className="btn btn-terracotta" style={{ padding: 16, fontSize: 15 }}>
        {busy ? t("orders.uploading") : t("common.sendProof")}
      </button>
      {order.checkoutMode !== "zelle-link" && <ChangeMethod disabled={busy} onClick={() => { setPhase("choose"); setError(""); }} />}
    </> : undefined
  );
}

/** "Change payment method" link, so the customer is never trapped in card or Zelle. */
function ChangeMethod({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  const { t } = useI18n();
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="btn"
      style={{ background: "transparent", color: "var(--text-faint)", fontSize: 12.5, fontWeight: 700, padding: 8, flex: "none" }}
    >
      {t("pay.changeMethod")}
    </button>
  );
}

export default function PayPage() {
  return (
    <Suspense fallback={<div style={{ flex: 1, display: "grid", placeItems: "center" }}><div className="spinner" /></div>}>
      <PayInner />
    </Suspense>
  );
}


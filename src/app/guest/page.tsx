"use client";
import DeliveryPhotoView from "@/components/DeliveryPhotoView";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import { localeHref } from "@/lib/seo";
import { loginUrl } from "@/lib/nav";
import { customerOrderStatus, type GuestOrderLinkSummary, type LockedOrderLink } from "@/lib/customerOrderSummary";
import { ORDER_SUPPORT_EMAIL } from "@/lib/orderSupport";
import { orderTimeWindowLabel, serviceDateLabel } from "@/lib/serviceSchedule";
import { fmtCents } from "@/lib/format";
import OrderLinkVerification from "@/components/portal/OrderLinkVerification";
import PickupDetails from "@/components/portal/PickupDetails";
import styles from "@/app/complete-order/tracking.module.css";

const ENDPOINT = "/api/guest/access";
const STORAGE_KEY = "not-guest-order-link";
const VALID_TOKEN = /^[A-Za-z0-9_-]{43}$/;
type AccessView = LockedOrderLink | { verified: true; order: GuestOrderLinkSummary };

export default function GuestAccessPage() {
  const { locale } = useI18n();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    function open() {
      const fragment = window.location.hash.slice(1);
      let next = VALID_TOKEN.test(fragment) ? fragment : "";
      try {
        if (!fragment) next = sessionStorage.getItem(STORAGE_KEY) || "";
        if (next) sessionStorage.setItem(STORAGE_KEY, next);
        else sessionStorage.removeItem(STORAGE_KEY);
        if (fragment) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      } catch { /* Keep the fragment when session storage is unavailable. */ }
      setToken(VALID_TOKEN.test(next) ? next : "");
    }
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return <main className={styles.page}>
    <header className={styles.header}><Link href="/" className={styles.brand}>NOT A CROISSANT</Link></header>
    {token ? <GuestOrder key={token} token={token} /> : <><h1>{locale === "en" ? "Your order" : "Tu pedido"}</h1>
      {token === null ? <p role="status">{locale === "en" ? "Loading…" : "Cargando…"}</p> : <p>{locale === "en" ? "Open the tracking link from your order message." : "Abre el enlace de seguimiento del mensaje de tu pedido."}</p>}</>}
  </main>;
}

function GuestOrder({ token }: { token: string }) {
  const { loading, user, getToken } = useAuth();
  const { locale } = useI18n(), en = locale === "en";
  const router = useRouter();
  const [view, setView] = useState<AccessView | null>(null);
  const [error, setError] = useState(""), [accountError, setAccountError] = useState("");
  const [checking, setChecking] = useState(true), [opening, setOpening] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true, inFlight = false, controller: AbortController | null = null;
    async function read() {
      if (inFlight) return;
      inFlight = true;
      controller = new AbortController();
      try {
        const response = await fetch(ENDPOINT, {
          method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal: controller.signal,
          body: JSON.stringify({ action: "read", token }),
        });
        if (!active) return;
        if (!response.ok) {
          setView(null);
          setError(response.status === 403 ? "INVALID_LINK" : "ACCESS_FAILED");
          return;
        }
        const data: AccessView = await response.json();
        if (active) { setView(data); setError(""); }
      } catch {
        if (active) { setView(null); setError("ACCESS_FAILED"); }
      } finally {
        inFlight = false;
        if (active) setChecking(false);
      }
    }
    void read();
    const visible = () => { if (document.visibilityState === "visible") void read(); };
    const interval = window.setInterval(visible, 60_000);
    window.addEventListener("focus", visible);
    return () => { active = false; controller?.abort(); window.clearInterval(interval); window.removeEventListener("focus", visible); };
  }, [token, refresh]);

  async function openInAccount() {
    setOpening(true);
    setAccountError("");
    try {
      const auth = await getToken();
      if (!auth) throw new Error();
      const response = await fetch(ENDPOINT, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` }, cache: "no-store",
        body: JSON.stringify({ action: "open", token }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error();
      if (data.destination?.startsWith("/app/admin?")) router.replace(data.destination);
      else if (data.orderId) router.replace(`${localeHref("/app/orders", locale)}#order-${encodeURIComponent(data.orderId)}`);
      else throw new Error();
    } catch {
      setAccountError(en ? "Open the order in the browser you used to buy, or verify the code and sign in with the order email." : "Abre el pedido en el navegador que usaste para comprar, o verifica el código e inicia sesión con el correo del pedido.");
    } finally {
      setOpening(false);
    }
  }

  const orderNum = view ? (view.verified ? view.order.orderNum : view.tracking.orderNum) : "";
  return <>
    <h1 className={styles.pageTitle}>{en ? "Your order" : "Tu pedido"}{orderNum && <small>{orderNum}</small>}</h1>
    {checking ? <p role="status">{en ? "Loading your order…" : "Cargando tu pedido…"}</p> : null}
    {error && <section className={styles.card}>
      <p role="alert">{error === "INVALID_LINK" ? (en ? "This link is invalid or has expired." : "El enlace no es válido o ha caducado.") : (en ? "We couldn't load your order." : "No pudimos cargar tu pedido.")}</p>
      {error !== "INVALID_LINK" && <button className="btn" onClick={() => setRefresh(value => value + 1)}>{en ? "Try again" : "Reintentar"}</button>}
      <a href={`mailto:${ORDER_SUPPORT_EMAIL}`}>{en ? "Get help with this order" : "Pedir ayuda con este pedido"}</a>
    </section>}
    {view && (view.verified
      ? <><GuestOrderDetails order={view.order} locale={locale} />{view.order.deliveryPhotoAt && <DeliveryPhotoView key={view.order.deliveryPhotoAt} access={{ token }} locale={locale} />}</>
      : <OrderLinkVerification locked={view} locale={locale} endpoint={ENDPOINT} credentials={{ token }} onVerified={() => setRefresh(value => value + 1)} />)}
    {view && <section className={styles.card}>
      <h2>{en ? "Manage this order" : "Gestionar este pedido"}</h2>
      <p>{en ? "To manage payment, use the browser where you placed this order or sign in with its verified email." : "Para gestionar el pago, usa el navegador donde hiciste el pedido o inicia sesión con su correo verificado."}</p>
      {user ? <button type="button" className="btn" disabled={opening || loading} onClick={() => void openInAccount()}>{en ? "Open with my session" : "Abrir con mi sesión"}</button>
        : <Link href={localeHref(loginUrl("/guest", `?lang=${locale}`), locale)}>{en ? "Sign in" : "Iniciar sesión"}</Link>}
      {accountError && <p role="alert">{accountError}</p>}
      {view.verified && <a href={`mailto:${ORDER_SUPPORT_EMAIL}`}>{en ? "Get help with this order" : "Pedir ayuda con este pedido"}</a>}
    </section>}
  </>;
}

function GuestOrderDetails({ order, locale }: { order: GuestOrderLinkSummary; locale: "es" | "en" }) {
  const en = locale === "en";
  const address = order.address && [order.address.line1, order.address.line2, order.address.city, order.address.zip].filter(Boolean).join(", ");
  const paymentLabels = en ? { paid: "Paid", pending: "Payment pending", failed: "Payment failed", refunded: "Refunded" }
    : { paid: "Pagado", pending: "Pago pendiente", failed: "Pago fallido", refunded: "Reembolsado" };
  return <>
    <section className={`${styles.card} ${styles.status}`}>
      <h2 aria-live="polite">{customerOrderStatus(order, locale)}</h2>
      <p>{paymentLabels[order.paymentStatus]}</p>
      {order.date && <p>{serviceDateLabel(order.date, locale)}{order.deliveryWindowStart ? ` · ${orderTimeWindowLabel(order, locale)}` : ""}</p>}
      {address && <p>{address}</p>}
      {order.pickupDetails && <PickupDetails details={order.pickupDetails} locale={locale} />}
    </section>
    <section className={styles.card}>
      <h2>{en ? "What you ordered" : "Lo que pediste"}</h2>
      <ul className={styles.items}>{order.items.map((item, i) => <li key={i}><span>{item.qty} × {item.name}</span></li>)}</ul>
      <p><strong>Total {fmtCents(order.totalCents)}</strong></p>
    </section>
  </>;
}

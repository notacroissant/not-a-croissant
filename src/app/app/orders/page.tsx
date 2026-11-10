"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useCart, type CartQty } from "@/context/CartContext";
import { useI18n } from "@/context/I18nContext";
import { useInvoiceSync } from "@/components/portal/useInvoiceSync";
import { SkeletonCard } from "@/components/ui/Skeleton";
import PageHeader from "@/components/ui/PageHeader";
import { groupCustomerOrders } from "@/lib/customerOrderCardState";
import type { Order } from "@/lib/types";
import CustomerOrderCard from "./CustomerOrderCard";
import styles from "./orders.module.css";

export default function OrdersPage() {
  const { user } = useAuth();
  const { setCart } = useCart();
  const { locale, t } = useI18n();
  const en = locale === "en";
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const invoiceSync = useInvoiceSync(orders);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const focusedOrderHash = useRef("");

  useEffect(() => {
    if (!user) return;
    // We sort locally to avoid a Firestore composite index.
    const q = query(collection(db, "orders"), where("userId", "==", user.uid));
    const unsubscribe = onSnapshot(q, snap => {
      const list = snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      setOrders(list); setError(""); setLoading(false);
    }, err => {
      console.error("[orders] listener failed", err);
      setError(t("orders.error")); setLoading(false);
    });
    return unsubscribe;
  }, [user, t]);

  const grouped = groupCustomerOrders(orders);
  const activeCount = grouped.action.length + grouped.progress.length;

  useEffect(() => {
    // A shared order link can be opened before Firestore paints it.
    // Preserve one-time focus without stealing it on subsequent live updates.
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

  function repeat(order: Order) {
    const qty: CartQty = { cf: 0, cz: 0, dl: 0, jq: 0 };
    for (const item of order.items) qty[item.productId] = (qty[item.productId] || 0) + item.qty;
    setCart(qty);
    router.push("/app/checkout");
  }

  return <>
    <PageHeader eyebrow={t("orders.eyebrow")} title={t("orders.title")} />
    <div className={styles.page}>
      <p className={styles.pageIntro}>{en
        ? "See what to do next, your payment status, and your order details — all in one place."
        : "Consulta qué toca hacer, el estado del pago y los detalles de cada pedido."}</p>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {invoiceSync.failed && <p className={styles.error} role="status">{en
        ? "We couldn't update your invoice status. We'll retry automatically."
        : "No pudimos actualizar la factura. Reintentaremos automáticamente."}</p>}

      {loading ? <div className={styles.skeleton}><SkeletonCard height={156} /><SkeletonCard height={156} /></div> : <>
        {activeCount === 0 && <div className={styles.empty}>
          <strong>{en ? "No active orders right now" : "No tienes pedidos activos"}</strong>
          <p>{en ? "Ready for more medialunas?" : "¿Te apetecen unas medialunas?"}</p>
          <Link href="/app">{en ? "Explore the store" : "Ver la tienda"}</Link>
        </div>}

        {grouped.action.length > 0 && <section className={styles.section} aria-labelledby="orders-action-title">
          <header className={styles.sectionHead}>
            <h2 id="orders-action-title">{en ? "You have something to do" : "Tienes algo pendiente"}</h2>
            <span>{grouped.action.length}</span>
          </header>
          <p className={styles.sectionInfo}>{en
            ? "Only these orders need your attention."
            : "Estos son los únicos pedidos que necesitan una acción tuya."}</p>
          <div className={styles.cards} data-kind="action">
            {grouped.action.map(order => <CustomerOrderCard key={order.id} order={order} onRepeat={repeat} />)}
          </div>
        </section>}

        {grouped.progress.length > 0 && <section className={styles.section} aria-labelledby="orders-progress-title">
          <header className={styles.sectionHead}>
            <h2 id="orders-progress-title">{en ? "All on track" : "En curso"}</h2>
            <span>{grouped.progress.length}</span>
          </header>
          <p className={styles.sectionInfo}>{en
            ? "Waiting for NOT or already progressing — no second payment needed."
            : "En espera de NOT o avanzando. No necesitas pagar de nuevo."}</p>
          <div className={styles.cards} data-kind="progress">
            {grouped.progress.map(order => <CustomerOrderCard key={order.id} order={order} onRepeat={repeat} />)}
          </div>
        </section>}

        {grouped.history.length > 0 && <section className={styles.section} aria-labelledby="orders-history-title">
          <header className={styles.sectionHead}>
            <h2 id="orders-history-title">{en ? "Order history" : "Historial"}</h2>
            <span>{grouped.history.length}</span>
          </header>
          <div className={styles.cards} data-kind="history">
            {grouped.history.map(order => <CustomerOrderCard key={order.id} order={order} onRepeat={repeat} />)}
          </div>
        </section>}
      </>}
    </div>
  </>;
}

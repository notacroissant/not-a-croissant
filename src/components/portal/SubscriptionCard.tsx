"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useI18n } from "@/context/I18nContext";
import { fmtCents, fmtQtyUnit } from "@/lib/format";
import { lineTotalCents, minQtyOf, productName, smallestStep, snapQty, stepDown } from "@/lib/catalog";
import { MAX_SUBSCRIPTION_QTY, subscriptionIssueMessage, validateSubscriptionSelection, type SubscriptionIssue } from "@/lib/subscriptionRules";
import type { Product } from "@/lib/types";
import Link from "next/link";
import { serviceDateLabel } from "@/lib/serviceSchedule";
import { IconLabel } from "@/components/ui/Icon";

/**
 * Weekly subscription manager (Mi cuenta). The customer picks products + pickup
 * or delivery and activates it; every Monday the server reserves that week's
 * order (unpaid — pay from "Mis pedidos"). Managed via /api/subscription.
 */
export default function SubscriptionCard() {
  const { getToken, profile } = useAuth();
  const { catalog } = useCart();
  const { locale, t } = useI18n();
  const products = catalog.filter((p) => p.active !== false);

  const en = locale === "en";
  const [upcoming, setUpcoming] = useState<{ generationAt: number; batchDate: string; pickupDate: string | null; deliveryDate: string | null; deliveryFeeCents: number } | null>(null);
  const [skipWeek, setSkipWeek] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [items, setItems] = useState<Record<string, number>>({});
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [lastOrderIssue, setLastOrderIssue] = useState<SubscriptionIssue | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const res = await fetch("/api/subscription", { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) throw new Error(data.error || t("account.subError"));
        setUpcoming(data.upcoming ?? null);
        const sub = data?.subscription;
        if (sub) {
          setSkipWeek(sub.skipWeek ?? null);
          setItems(sub.items ?? {});
          setFulfillment(sub.fulfillment === "delivery" ? "delivery" : "pickup");
          setActive(sub.active === true);
          setLastOrderIssue(sub.lastOrderIssue ?? null);
        }
      } catch (e) {
        if (live) setErr((e as Error).message);
      } finally {
        if (live) setLoaded(true);
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => setMsg(""), 2500);
    return () => clearTimeout(timer);
  }, [msg]);

  const itemsCents = products.reduce((a, p) => a + lineTotalCents(p, items[p.id] || 0), 0);
  const deliveryFee = fulfillment === "delivery" ? upcoming?.deliveryFeeCents ?? null : 0;
  const totalCents = itemsCents + (deliveryFee ?? 0);
  const serviceDate = fulfillment === "delivery" ? upcoming?.deliveryDate : upcoming?.pickupDate;
  const skipping = Boolean(upcoming && skipWeek === upcoming.batchDate);
  const hasItems = Object.values(items).some((n) => n > 0);
  const hasAddress = Boolean(profile?.address?.line1);
  const selection = validateSubscriptionSelection(items, catalog, fulfillment);
  const issue: SubscriptionIssue | null = selection.issue
    ?? (fulfillment === "delivery" && !hasAddress ? { code: "MISSING_ADDRESS" } : null);
  const unavailableIds = Object.keys(items).filter(id => items[id] > 0 && !products.some(p => p.id === id));

  function bump(product: Product, direction: -1 | 1) {
    setItems((it) => {
      const id = product.id;
      const step = smallestStep(product);
      const next = direction > 0
        ? Math.min(MAX_SUBSCRIPTION_QTY, snapQty(product, (it[id] || 0) + step))
        : stepDown(product, it[id] || 0, step);
      const copy = { ...it };
      if (next === 0) delete copy[id];
      else copy[id] = next;
      return copy;
    });
  }

  async function save(nextActive: boolean, nextSkipWeek = skipWeek) {
    if (nextActive && issue) {
      setErr(subscriptionIssueMessage(issue, locale));
      return;
    }
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const token = await getToken();
      const res = await fetch("/api/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ items, fulfillment, active: nextActive, locale, skipWeek: upcoming && nextSkipWeek === upcoming.batchDate ? nextSkipWeek : null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.issue ? subscriptionIssueMessage(data.issue, locale) : data.error || t("account.subError"));
      setActive(nextActive);
      setSkipWeek(nextSkipWeek);
      if (nextActive) setLastOrderIssue(null);
      setMsg(t("account.subSaved"));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const chip = (on: boolean, label: React.ReactNode, onClick: () => void, disabled = false) => (
    <button
      onClick={onClick}
      disabled={disabled}
      className="btn"
      style={{
        background: on ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .1)",
        color: on ? "#fff" : "var(--text-faint)",
        padding: "6px 13px",
        fontSize: 12,
        fontWeight: 700,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {label}
    </button>
  );

  return (
    <div className="card" style={{ padding: 18, flex: "none" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 14.5 }}><IconLabel name="medialuna" size={15}>{t("account.subTitle")}</IconLabel></div>
        <span
          style={{
            borderRadius: 999,
            padding: "3px 10px",
            fontSize: 10.5,
            fontWeight: 700,
            background: active ? "rgba(74,124,89,.15)" : "rgb(var(--ink-rgb) / .08)",
            color: active ? "#2f5d3c" : "var(--text-faint)",
          }}
        >
          {active ? t("account.subActive") : t("account.subPaused")}
        </span>
      </div>
      <div style={{ fontSize: 12.5, color: "rgb(var(--ink-rgb) / .65)", marginTop: 4, lineHeight: 1.5 }}>{t("account.subBody")}</div>

      {!loaded && <p role="status">{en ? "Loading subscription…" : "Cargando suscripción…"}</p>}
      {loaded && (
        <>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", margin: "13px 0 7px" }}>
            {t("account.subChoose")}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {products.map((p) => (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.emoji} {productName(p, locale)}</div>
                  <div style={{ fontSize: 10.5, color: "var(--text-faint)", marginTop: 2 }}>{t("account.subMinimum", { qty: fmtQtyUnit(p.unit, minQtyOf(p), locale) })}</div>
                </div>
                <button onClick={() => bump(p, -1)} aria-label={t("account.subDecrease", { name: productName(p, locale) })} disabled={busy || !(items[p.id] > 0)} className="btn" style={{ width: 44, height: 44, borderRadius: 999, padding: 0, background: "#fff", border: "1px solid var(--line)", color: "var(--terracotta)" }}>−</button>
                <span style={{ minWidth: 34, textAlign: "center", fontWeight: 700 }}>{fmtQtyUnit(p.unit, items[p.id] || 0, locale)}</span>
                <button onClick={() => bump(p, 1)} aria-label={t("account.subIncrease", { name: productName(p, locale) })} disabled={busy || (items[p.id] || 0) >= MAX_SUBSCRIPTION_QTY || minQtyOf(p) > MAX_SUBSCRIPTION_QTY} className="btn" style={{ width: 44, height: 44, borderRadius: 999, padding: 0, background: "#fff", border: "1px solid var(--line)", color: "var(--terracotta)" }}>＋</button>
              </div>
            ))}
          </div>
          {unavailableIds.length > 0 && (
            <button className="btn" disabled={busy} onClick={() => setItems(current => Object.fromEntries(Object.entries(current).filter(([id]) => !unavailableIds.includes(id))))} style={{ marginTop: 8, fontSize: 12 }}>
              {t("account.subRemoveUnavailable")}
            </button>
          )}

          <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
            {chip(fulfillment === "pickup", <IconLabel name="pin" size={13}>{en ? "Pickup" : "Recogida"}</IconLabel>, () => setFulfillment("pickup"), busy)}
            {chip(fulfillment === "delivery", <IconLabel name="truck" size={13}>{en ? "Delivery" : "Entrega"}</IconLabel>, () => setFulfillment("delivery"), busy || !hasAddress)}
          </div>
          {!hasAddress && (
            <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 5 }}>{t("account.subNeedsAddr")}</div>
          )}

          {hasItems && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 700, marginTop: 12 }}>
              <span>{t("account.subTotal")}</span>
              <span style={{ color: "var(--terracotta)" }}>{deliveryFee === null ? (en ? "Loading…" : "Cargando…") : fmtCents(totalCents)}</span>
            </div>
          )}
          {hasItems && fulfillment === "delivery" && <p style={{ fontSize: 12, lineHeight: 1.5 }}>
            {en ? "Products" : "Productos"}: {fmtCents(itemsCents)} · {en ? "Delivery" : "Entrega"}: {deliveryFee === null ? "…" : fmtCents(deliveryFee)}.
            {en ? " Delivery must be confirmed by our team before payment." : " El equipo debe confirmar la entrega antes del pago."}
          </p>}
          {upcoming && <div style={{ marginTop: 12, padding: 12, border: "1px solid var(--line)", borderRadius: 12, fontSize: 13, lineHeight: 1.6 }}>
            <strong>{en ? "Next scheduled order" : "Próximo pedido programado"}</strong>
            <div>{en ? "Generation" : "Generación"}: {new Intl.DateTimeFormat(en ? "en-US" : "es-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" }).format(upcoming.generationAt)} (NY)</div>
            <div>{en ? "Estimated service date" : "Fecha prevista"}: {serviceDate ? serviceDateLabel(serviceDate, locale) : (en ? "No date available" : "Sin fecha disponible")}</div>
            <div>{!active ? (en ? "Paused: no orders will be created until you activate it." : "Pausada: no se crearán pedidos hasta que la actives.") : skipping ? (en ? "This week will be skipped; following weeks remain active." : "Esta semana se omitirá; las siguientes siguen activas.") : (en ? "No automatic charges. Prices and availability are checked each week." : "Sin cobros automáticos. Revisamos precios y disponibilidad cada semana.")}</div>
            {active && <button className="btn" disabled={busy || !upcoming || Boolean(issue)} onClick={() => save(true, skipping ? null : upcoming.batchDate)} style={{ marginTop: 8, minHeight: 44 }}>
              {skipping ? (en ? "Restore this week" : "Restaurar esta semana") : (en ? "Skip this scheduled week" : "Saltar esta semana programada")}
            </button>}
            <p style={{ marginBottom: 0 }}>{en ? "Changes apply to future orders. Already created orders are managed separately." : "Los cambios se aplican a futuros pedidos. Los pedidos ya creados se gestionan por separado."} <Link href="/app/orders">{en ? "My orders" : "Mis pedidos"}</Link></p>
          </div>}
          {issue && <div role="status" style={{ fontSize: 12, color: "var(--terracotta)", marginTop: 10 }}>{subscriptionIssueMessage(issue, locale)}</div>}
          {lastOrderIssue && <div role="status" style={{ fontSize: 12, color: "var(--terracotta)", marginTop: 10 }}>{t("account.subLastOrderBlocked", { reason: subscriptionIssueMessage(lastOrderIssue, locale) })}</div>}

          <div style={{ display: "flex", gap: 8, marginTop: 13 }}>
            {active ? (
              <>
                <button onClick={() => save(true)} className="btn btn-terracotta" disabled={busy || !upcoming || Boolean(issue)} style={{ flex: 1, padding: 11, fontSize: 13 }}>
                  {busy ? "…" : t("account.subSave")}
                </button>
                <button onClick={() => save(false)} className="btn" disabled={busy} style={{ padding: 11, fontSize: 13, background: "transparent", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "rgb(var(--ink-rgb) / .7)" }}>
                  {t("account.subPause")}
                </button>
              </>
            ) : (
              <button onClick={() => save(true)} className="btn btn-terracotta" disabled={busy || !upcoming || Boolean(issue)} style={{ flex: 1, padding: 11, fontSize: 13 }}>
                {busy ? "…" : t("account.subActivate")}
              </button>
            )}
          </div>
          {msg && <div style={{ fontSize: 12, color: "#2f5d3c", fontWeight: 700, marginTop: 8 }}>{msg}</div>}
          {err && <div style={{ fontSize: 12, color: "var(--terracotta)", marginTop: 8 }}>{err}</div>}
        </>
      )}
    </div>
  );
}

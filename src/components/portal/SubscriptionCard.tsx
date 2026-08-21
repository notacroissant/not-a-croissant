"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useI18n } from "@/context/I18nContext";
import { fmtCents } from "@/lib/format";
import { lineTotalCents } from "@/lib/catalog";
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

  const [loaded, setLoaded] = useState(false);
  const [items, setItems] = useState<Record<string, number>>({});
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const res = await fetch("/api/subscription", { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json().catch(() => ({}));
        const sub = data?.subscription;
        if (sub) {
          setItems(sub.items ?? {});
          setFulfillment(sub.fulfillment === "delivery" ? "delivery" : "pickup");
          setActive(sub.active === true);
        }
      } finally {
        setLoaded(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalCents = products.reduce((a, p) => a + lineTotalCents(p, items[p.id] || 0), 0);
  const hasItems = Object.values(items).some((n) => n > 0);
  const hasAddress = Boolean(profile?.address?.line1);

  function bump(id: string, delta: number) {
    setItems((it) => {
      const next = Math.max(0, (it[id] || 0) + delta);
      const copy = { ...it };
      if (next === 0) delete copy[id];
      else copy[id] = next;
      return copy;
    });
  }

  async function save(nextActive: boolean) {
    if (nextActive && !hasItems) {
      setErr(t("account.subPickPrompt"));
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
        body: JSON.stringify({ items, fulfillment, active: nextActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t("account.subError"));
      setActive(nextActive);
      setMsg(t("account.subSaved"));
      setTimeout(() => setMsg(""), 2500);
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
        color: on ? "#fff" : "rgb(var(--ink-rgb) / .6)",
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
            color: active ? "#2f5d3c" : "rgb(var(--ink-rgb) / .55)",
          }}
        >
          {active ? t("account.subActive") : t("account.subPaused")}
        </span>
      </div>
      <div style={{ fontSize: 12.5, color: "rgb(var(--ink-rgb) / .65)", marginTop: 4, lineHeight: 1.5 }}>{t("account.subBody")}</div>

      {loaded && (
        <>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "rgb(var(--ink-rgb) / .5)", margin: "13px 0 7px" }}>
            {t("account.subChoose")}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {products.map((p) => (
              <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13 }}>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {p.emoji} {locale === "en" ? p.nameEn || p.nameEs : p.nameEs}
                </span>
                <button onClick={() => bump(p.id, -1)} className="btn" style={{ width: 26, height: 26, borderRadius: 999, padding: 0, background: "#fff", border: "1px solid var(--line)", color: "var(--terracotta)" }}>−</button>
                <span style={{ minWidth: 16, textAlign: "center", fontWeight: 700 }}>{items[p.id] || 0}</span>
                <button onClick={() => bump(p.id, 1)} className="btn" style={{ width: 26, height: 26, borderRadius: 999, padding: 0, background: "#fff", border: "1px solid var(--line)", color: "var(--terracotta)" }}>＋</button>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
            {chip(fulfillment === "pickup", <IconLabel name="pin" size={13}>Pickup</IconLabel>, () => setFulfillment("pickup"))}
            {chip(fulfillment === "delivery", <IconLabel name="truck" size={13}>Delivery</IconLabel>, () => setFulfillment("delivery"), !hasAddress)}
          </div>
          {!hasAddress && (
            <div style={{ fontSize: 11, color: "rgb(var(--ink-rgb) / .5)", marginTop: 5 }}>{t("account.subNeedsAddr")}</div>
          )}

          {hasItems && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 700, marginTop: 12 }}>
              <span>{t("account.subTotal")}</span>
              <span style={{ color: "var(--terracotta)" }}>{fmtCents(totalCents)}</span>
            </div>
          )}

          <div style={{ display: "flex", gap: 8, marginTop: 13 }}>
            {active ? (
              <>
                <button onClick={() => save(true)} className="btn btn-terracotta" disabled={busy} style={{ flex: 1, padding: 11, fontSize: 13 }}>
                  {busy ? "…" : t("account.subSave")}
                </button>
                <button onClick={() => save(false)} className="btn" disabled={busy} style={{ padding: 11, fontSize: 13, background: "transparent", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "rgb(var(--ink-rgb) / .7)" }}>
                  {t("account.subPause")}
                </button>
              </>
            ) : (
              <button onClick={() => save(true)} className="btn btn-terracotta" disabled={busy} style={{ flex: 1, padding: 11, fontSize: 13 }}>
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

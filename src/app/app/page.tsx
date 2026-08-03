"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { fmtCents } from "@/lib/format";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import type { Locale } from "@/lib/i18n";
import { useStoreConfig } from "@/components/useStoreConfig";
import { needsAction } from "@/lib/orderState";
import Mascot from "@/components/Mascot";
import AppHeader from "@/components/ui/AppHeader";
import SectionLabel from "@/components/ui/SectionLabel";
import Icon from "@/components/ui/Icon";
import type { Order, Product } from "@/lib/types";

export default function ShopPage() {
  const { qty, setQty, count, totalCents, hasItems, catalog } = useCart();
  const products = catalog.filter((p) => p.active !== false);
  const { user, profile } = useAuth();
  const { locale, t } = useI18n();
  const store = useStoreConfig();
  const router = useRouter();

  const firstName = (profile?.name || user?.displayName || "").trim().split(" ")[0];

  // Surface orders waiting on the customer (pay / upload proof) right on the shop.
  const [pendingCount, setPendingCount] = useState(0);
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, "orders"), where("userId", "==", user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        let n = 0;
        snap.forEach((d) => {
          if (needsAction({ id: d.id, ...(d.data() as Omit<Order, "id">) })) n++;
        });
        setPendingCount(n);
      },
      () => {}
    );
    return unsub;
  }, [user]);

  return (
    <>
      <AppHeader
        right={
          <Link
            href="/app/checkout"
            onClick={(e) => {
              if (!hasItems) e.preventDefault();
            }}
            aria-label={t("store.checkout")}
            style={{
              position: "relative",
              width: 46,
              height: 46,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: hasItems ? 1 : 0.5,
              transition: "opacity .2s, transform .2s",
            }}
          >
            <Mascot size={38} />
            {hasItems && (
              <span
                style={{
                  position: "absolute",
                  top: -2,
                  right: -2,
                  background: "var(--terracotta)",
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  borderRadius: 999,
                  padding: "1px 6px",
                  boxShadow: "0 2px 6px rgba(180,83,42,.4)",
                }}
              >
                {count}
              </span>
            )}
          </Link>
        }
      />

      <div style={{ padding: "18px 20px 0", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        {!store.preordersOpen && (
          <div
            className="card"
            style={{ padding: "14px 16px", background: "var(--amber-bg, #fdf1d6)", border: "1px solid rgba(180,120,20,.3)", fontSize: 13, lineHeight: 1.5, color: "var(--ink)", flex: "none" }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4 }}>{t("store.closedTitle")}</div>
            {store.closedMessage}
          </div>
        )}
        {pendingCount > 0 && (
          <Link
            href="/app/orders"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              padding: "12px 14px",
              borderRadius: 14,
              background: "rgba(180,83,42,.08)",
              border: "1px solid rgba(180,83,42,.28)",
              flex: "none",
            }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Icon name="lock" size={17} stroke={2.1} color="var(--terracotta)" />
              <span style={{ fontWeight: 700, fontSize: 13.5, color: "var(--ink)" }}>
                {t(pendingCount > 1 ? "store.pendingMany" : "store.pendingOne", { n: pendingCount })}
              </span>
            </span>
            <Icon name="chevronRight" size={18} color="var(--terracotta)" />
          </Link>
        )}
        {/* Greeting */}
        <div style={{ flex: "none", marginBottom: 2 }}>
          <SectionLabel>{t("store.badge")}</SectionLabel>
          <div className="display" style={{ fontSize: 28, lineHeight: 1.02, marginTop: 6 }}>
            {t("store.hello")}{firstName ? `, ${firstName}` : ""}
          </div>
          <div className="serif-italic" style={{ fontSize: 16.5, color: "var(--terracotta)", marginTop: 4 }}>
            {t("store.tagline")}
          </div>
        </div>

        <div className="portal-grid">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} qty={qty[p.id] || 0} setQty={(d) => setQty(p.id, d)} />
          ))}
        </div>

        {/* Sticky checkout bar */}
        {hasItems && (
          <div
            style={{
              position: "sticky",
              bottom: 0,
              marginTop: "auto",
              paddingTop: 12,
              paddingBottom: 14,
              background: "linear-gradient(to top, var(--cream) 62%, transparent)",
              flex: "none",
            }}
          >
            <button
              onClick={() => router.push("/app/checkout")}
              className="btn btn-primary"
              style={{ width: "100%", padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 15 }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ background: "rgba(246,239,228,.18)", borderRadius: 999, padding: "2px 9px", fontSize: 13 }}>{count}</span>
                {t("store.checkout")}
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {fmtCents(totalCents)}
                <Icon name="arrowRight" size={18} />
              </span>
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/** Localized product name + price sub-label (sub has no en column, so light-swap the unit word). */
function productText(p: Product, locale: Locale): { name: string; sub: string } {
  if (locale === "en") {
    return {
      name: p.nameEn || p.nameEs,
      sub: (p.sub || "").replaceAll("docena", "dozen").replaceAll("unidad", "unit"),
    };
  }
  return { name: p.nameEs, sub: p.sub };
}

function ProductCard({ product: p, qty, setQty }: { product: Product; qty: number; setQty: (delta: number) => void }) {
  const { locale, t } = useI18n();
  const { name, sub } = productText(p, locale);
  const selected = qty > 0;
  const stock = typeof p.stock === "number" ? p.stock : null;
  const soldOut = stock === 0;
  return (
    <div
      className="card"
      style={{
        padding: "13px 14px",
        display: "flex",
        gap: 14,
        alignItems: "center",
        flex: "none",
        borderColor: selected ? "rgba(180,83,42,.35)" : "var(--line)",
        transition: "border-color .15s ease",
      }}
    >
      <div
        style={{
          width: 60,
          height: 60,
          background: "var(--cream-alt)",
          borderRadius: 14,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 26,
          overflow: "hidden",
          flex: "none",
        }}
      >
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt={name} width={60} height={60} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          p.emoji
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 15, opacity: soldOut ? 0.55 : 1 }}>{name}</div>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--terracotta)", marginTop: 3, opacity: soldOut ? 0.55 : 1 }}>{sub}</div>
        {stock !== null && stock > 0 && stock <= 12 && (
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--terracotta)", marginTop: 3 }}>{t("store.left", { n: stock })}</div>
        )}
      </div>
      {soldOut ? (
        <span style={{ background: "rgba(59,10,10,.1)", color: "rgba(59,10,10,.55)", borderRadius: 999, padding: "7px 13px", fontSize: 12, fontWeight: 700, flex: "none" }}>
          {t("store.soldOut")}
        </span>
      ) : (
        <Stepper qty={qty} setQty={setQty} max={stock} />
      )}
    </div>
  );
}

function Stepper({ qty, setQty, max = null }: { qty: number; setQty: (delta: number) => void; max?: number | null }) {
  const { t } = useI18n();
  const btn = (delta: number, disabled: boolean, children: React.ReactNode) => (
    <button
      onClick={() => setQty(delta)}
      disabled={disabled}
      className="btn"
      style={{
        width: 30,
        height: 30,
        borderRadius: 999,
        background: "#fff",
        border: "1px solid var(--line)",
        color: disabled ? "rgba(59,10,10,.25)" : "var(--terracotta)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flex: "none",
      }}
      aria-label={delta > 0 ? t("common.add") : t("common.subtract")}
    >
      {children}
    </button>
  );
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        background: "var(--cream-alt)",
        borderRadius: 999,
        padding: 5,
        flex: "none",
      }}
    >
      {btn(-1, qty <= 0, <Icon name="minus" size={16} stroke={2.4} />)}
      <span style={{ minWidth: 18, textAlign: "center", fontWeight: 700, fontSize: 15 }}>{qty}</span>
      {btn(1, max !== null && qty >= max, <Icon name="plus" size={16} stroke={2.4} />)}
    </div>
  );
}

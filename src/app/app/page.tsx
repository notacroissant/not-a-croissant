"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { fmtCents, fmtQty, fmtQtyUnit } from "@/lib/format";
import { allowsHalfDozen, completionOptions, halfDozenRuleOk, MAX_QTY, qtyPresetsFor, snapQty } from "@/lib/catalog";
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

  // A half dozen can't be sold on its own — the cart has to reach a full dozen.
  const ruleOk = halfDozenRuleOk(
    products.map((p) => ({ qty: qty[p.id] || 0, dozenFactor: p.dozenFactor }))
  );
  // What the customer could add to get there — empty when the cart is already fine.
  const completions = completionOptions(products, qty);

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
              if (!hasItems || !ruleOk) e.preventDefault();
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
                {fmtQty(count)}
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
            <ProductCard key={p.id} product={p} qty={qty[p.id] || 0} setQty={(n) => setQty(p.id, n)} />
          ))}
        </div>

        {/* A half dozen can't go alone. Rather than just blocking, offer the
            cheapest ways out — one tap and the order is valid. */}
        {hasItems && !ruleOk && (
          <div
            className="card"
            style={{ padding: "12px 14px", background: "var(--cream-alt)", border: "1px solid rgba(180,83,42,.3)", fontSize: 12.5, lineHeight: 1.5, flex: "none", display: "flex", flexDirection: "column", gap: 9 }}
          >
            <div>
              <div style={{ fontWeight: 700, marginBottom: 3 }}>{t("store.completeTitle")}</div>
              {t("store.halfRule")}
            </div>
            {completions.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {completions.slice(0, 3).map((c) => {
                  const p = products.find((x) => x.id === c.productId);
                  if (!p) return null;
                  return (
                    <button
                      key={c.productId}
                      onClick={() => setQty(c.productId, (qty[c.productId] || 0) + c.addQty)}
                      className="btn"
                      style={{ padding: "8px 12px", fontSize: 12, fontWeight: 700, borderRadius: 999, background: "#fff", border: "1px solid rgba(180,83,42,.4)", color: "var(--terracotta)" }}
                    >
                      {t("store.completeAdd", {
                        qty: fmtQtyUnit(p.unit, c.addQty, locale),
                        name: productText(p, locale).name,
                      })}{" "}
                      · {fmtCents(c.addCents)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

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
              disabled={!ruleOk}
              style={{ width: "100%", padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 15, opacity: ruleOk ? 1 : 0.5 }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ background: "rgba(246,239,228,.18)", borderRadius: 999, padding: "2px 9px", fontSize: 13 }}>{fmtQty(count)}</span>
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

function ProductCard({ product: p, qty, setQty }: { product: Product; qty: number; setQty: (qty: number) => void }) {
  const { locale, t } = useI18n();
  const { name, sub } = productText(p, locale);
  const selected = qty > 0;
  const stock = typeof p.stock === "number" ? p.stock : null;
  const soldOut = stock === 0;
  const showHalfPrice = allowsHalfDozen(p) && !soldOut;
  return (
    <div
      className="card"
      style={{
        padding: "13px 14px",
        display: "flex",
        // The chips always take a row of their own under the name.
        gap: soldOut ? 14 : 10,
        flexWrap: soldOut ? "nowrap" : "wrap",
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
        {showHalfPrice && typeof p.halfDozenPriceCents === "number" && (
          <div style={{ fontSize: 11.5, color: "rgba(59,10,10,.55)", marginTop: 2 }}>
            {t("store.halfPrice", { price: fmtCents(p.halfDozenPriceCents) })}
          </div>
        )}
        {stock !== null && stock > 0 && stock <= 12 && (
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--terracotta)", marginTop: 3 }}>{t("store.left", { n: stock })}</div>
        )}
      </div>
      {soldOut ? (
        <span style={{ background: "rgba(59,10,10,.1)", color: "rgba(59,10,10,.55)", borderRadius: 999, padding: "7px 13px", fontSize: 12, fontWeight: 700, flex: "none" }}>
          {t("store.soldOut")}
        </span>
      ) : (
        <QtyPicker product={p} qty={qty} setQty={setQty} />
      )}
    </div>
  );
}

const chipStyle = (on: boolean): React.CSSProperties => ({
  flex: 1,
  minWidth: 58,
  padding: "9px 6px",
  fontSize: 12.5,
  fontWeight: 700,
  borderRadius: 999,
  background: on ? "var(--terracotta)" : "#fff",
  color: on ? "#fff" : "rgba(59,10,10,.65)",
  border: `1px solid ${on ? "var(--terracotta)" : "var(--line)"}`,
});

/**
 * The one quantity control, for every product. Chips pick an amount outright —
 * that's how the order actually gets said ("dame dos docenas"), and it's the only
 * way "½ docena" is reachable at all. The last chip opens a free field so a
 * five-dozen order for an office isn't capped by whatever presets we chose.
 */
function QtyPicker({ product: p, qty, setQty }: { product: Product; qty: number; setQty: (qty: number) => void }) {
  const { t, locale } = useI18n();
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");

  const presets = qtyPresetsFor(p);
  const stock = typeof p.stock === "number" ? p.stock : null;
  const ceiling = Math.min(MAX_QTY, stock ?? MAX_QTY);
  const onPreset = presets.find((v) => Math.abs(qty - v) < 0.001) ?? null;
  // A quantity nobody offered as a chip lives on the "Otra" chip instead.
  const otherOn = qty > 0 && onPreset === null;

  function commit() {
    // Closing an empty field backs out — it shouldn't wipe the line you had.
    if (draft.trim() !== "") {
      const n = snapQty(p, Number(draft.replace(",", ".")));
      setQty(Math.min(n, ceiling));
    }
    setTyping(false);
    setDraft("");
  }

  if (typing) {
    return (
      <div style={{ display: "flex", gap: 6, width: "100%", alignItems: "center" }}>
        <input
          className="field"
          inputMode="decimal"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          placeholder={t("store.otherQtyPrompt")}
          aria-label={t("store.otherQtyPrompt")}
          style={{ flex: 1, minWidth: 0, padding: "8px 12px", fontSize: 13 }}
        />
        <button onClick={commit} className="btn" style={{ ...chipStyle(true), flex: "none", padding: "9px 14px" }}>
          {t("store.otherQtyDone")}
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", width: "100%" }}>
      {presets
        .filter((v) => v <= ceiling)
        .map((v) => {
          const on = Math.abs(qty - v) < 0.001;
          return (
            <button
              key={v}
              // Tapping the chip that's already on takes the line back to zero.
              onClick={() => setQty(on ? 0 : v)}
              className="btn"
              style={chipStyle(on)}
            >
              {fmtQtyUnit(p.unit, v, locale)}
            </button>
          );
        })}
      <button
        onClick={() => {
          setDraft(otherOn ? String(qty) : "");
          setTyping(true);
        }}
        className="btn"
        style={chipStyle(otherOn)}
      >
        {otherOn ? fmtQtyUnit(p.unit, qty, locale) : t("store.otherQty")}
      </button>
    </div>
  );
}

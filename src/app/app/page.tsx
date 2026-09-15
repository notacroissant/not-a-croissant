"use client";

import { useEffect, useRef, useState } from "react";
import OrderInformation from "@/components/OrderInformation";
import SharedQtyStepper from "@/components/ui/QtyStepper";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { fmtCents, fmtQty, fmtQtyUnit } from "@/lib/format";
import { allowsHalfDozen, belowMinimum, completionOptions, halfDozenRuleOk, MAX_QTY, minQtyOf, priceLabel, snapQty, soloHalfOk, stepDown } from "@/lib/catalog";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import type { Locale } from "@/lib/i18n";
import { useStoreConfig } from "@/components/useStoreConfig";
import { needsAction } from "@/lib/orderState";
import { canOptimize } from "@/lib/imageHost";
import Mascot from "@/components/Mascot";
import AppHeader from "@/components/ui/AppHeader";
import SectionLabel from "@/components/ui/SectionLabel";
import Icon, { IconLabel } from "@/components/ui/Icon";
import AnimatedCents from "@/components/ui/Animated";
import Collapse from "@/components/ui/Collapse";
import { preparationFor, type Preparation } from "@/lib/kitchen";
import "./shop.css";
import type { Order, Product } from "@/lib/types";

/** The gap of the column the notices live in — see .nac-collapse in globals.css. */
const COLUMN_GAP = 12;

export default function ShopPage() {
  const { qty, setQty, totalCents, hasItems, catalog, lines, preparations } = useCart();
  const products = catalog.filter((p) => p.active !== false);
  const { user, profile } = useAuth();
  const { locale, t } = useI18n();
  const store = useStoreConfig();
  const router = useRouter();
  const [category, setCategory] = useState<"all" | Preparation>("all");
  const summary = useRef<HTMLElement>(null);
  const units = lines.reduce((n, line) => n + line.qty * (line.unit === "dozen" ? 12 : 1), 0);
  const groups = [
    { id: "bake", label: t("shop.groupBake"), note: t("shop.bakeNote") },
    { id: "frozen", label: t("shop.groupFrozen"), note: t("shop.frozenNote") },
    { id: "other", label: t("shop.groupOther"), note: t("shop.otherNote") },
  ].map(group => ({ ...group, products: products.filter(p => {
    const kind = preparationFor(p.id, { kinds: preparations, trayCapacity: 0 });
    return (kind === "unknown" ? "other" : kind) === group.id;
  }) })).filter(group => group.products.length);
  const reviewOrder = () => { summary.current?.scrollIntoView({ block: "start", behavior: "smooth" }); summary.current?.focus({ preventScroll: true }); };

  const availableGroups = groups.map(g => g.id).join(",");
  useEffect(() => {
    if (category !== "all" && !groups.some(g => g.id === category)) setCategory("all");
  }, [category, availableGroups]);

  const firstName = (profile?.name || user?.displayName || "").trim().split(" ")[0];

  // A half dozen can't be sold on its own — the cart has to reach a full dozen.
  const ruleOk = halfDozenRuleOk(
    products.map((p) => ({ qty: qty[p.id] || 0, dozenFactor: p.dozenFactor, soloOk: soloHalfOk(p) }))
  );
  // What the customer could add to get there — empty when the cart is already fine.
  const completions = completionOptions(products, qty);
  // Products in the cart below their own minimum (the pastry cream goes in threes).
  const short = belowMinimum(products, qty);
  const canCheckout = ruleOk && short.length === 0;

  // The notices now close at their own height instead of disappearing, which
  // means they stay mounted while empty — so hold on to the last thing they
  // said until they've finished closing, or they collapse as a blank box.
  const shortShown = useLastNonEmpty(short);
  const completionsShown = useLastNonEmpty(completions);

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
          <button type="button" className="btn shop-cart-button" onClick={reviewOrder} aria-label={t("shop.review")}>
            <Icon name="box" size={20} />
            <span>{t("shop.summary")}{hasItems && <small>{fmtCents(totalCents)}</small>}</span>
          </button>
        }
      />

      {/* En el teléfono, una columna. A partir de 1024px, dos: los productos a
          la izquierda y el carrito fijo a la derecha (ver .pane-2col en
          globals.css). El corte lo hace el CSS, no una condición en JS, para
          que no haya un primer pintado con la maqueta equivocada. */}
      <div className="pane-2col" style={{ padding: "18px 20px 0", flex: 1, overflowY: "auto" }}>
        <div className="pane-main">
        {!store.loading && !store.error && !store.preordersOpen && (
          <div
            className="card"
            style={{ padding: "14px 16px", background: "var(--amber-bg, #fdf1d6)", border: "1px solid rgba(180,120,20,.3)", fontSize: 13, lineHeight: 1.5, color: "var(--ink)", flex: "none" }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4 }}><IconLabel name="moon" size={14}>{t("store.closedTitle")}</IconLabel></div>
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
              background: "rgb(var(--accent-rgb) / .08)",
              border: "1px solid rgb(var(--accent-rgb) / .28)",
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
        <span id="shop-products" className="shop-step">{t("shop.stepProducts")}</span>
        <div style={{ flex: "none", marginBottom: 2 }}>
          <SectionLabel>{t("ordering.storeBadge")}</SectionLabel>
          <div className="display" style={{ fontSize: 28, lineHeight: 1.02, marginTop: 6 }}>
            {t("store.hello")}{firstName ? `, ${firstName}` : ""}
          </div>
          <div className="serif-italic" style={{ fontSize: 16.5, color: "var(--terracotta)", marginTop: 4 }}>
            {t("ordering.storeTagline")}
          </div>
        </div>

        {products.length === 0 ? (
          /* Every product deactivated from the panel. Until now this was a blank
             hole where the shop should be. */
          <div
            className="card nac-rise"
            style={{ padding: "34px 24px", textAlign: "center", flex: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}
          >
            <Mascot size={64} />
            <div className="display" style={{ fontSize: 19, lineHeight: 1.1 }}>{t("store.emptyTitle")}</div>
            <div style={{ fontSize: 13.5, lineHeight: 1.55, color: "rgb(var(--ink-rgb) / .62)", maxWidth: 280 }}>
              {t("store.emptyBody")}
            </div>
          </div>
        ) : (
          <>
            <nav className="shop-categories" aria-label={t("shop.categories")}>
              <button aria-pressed={category === "all"} onClick={() => setCategory("all")}>{t("shop.groupAll")}</button>
              {groups.map(g => <button key={g.id} aria-pressed={category === g.id} onClick={() => setCategory(g.id as Preparation)}>{g.label}</button>)}
            </nav>
            {groups.filter(g => category === "all" || category === g.id).map(group => <section key={group.id} className="shop-group" aria-label={group.label}>
              <h2>{group.label}</h2><p>{group.note}</p>
              <div className="portal-grid">{group.products.map((p, i) => <ProductCard key={p.id} index={i} product={p} qty={qty[p.id] || 0} setQty={(n) => setQty(p.id, n)} />)}</div>
            </section>)}
          </>
        )}
        </div>

        {/* La columna del carrito: los avisos que impiden pagar, el resumen y el
            botón. En el teléfono siguen debajo de los productos; en un monitor
            se quedan fijos a la derecha, a la vista todo el rato. */}
        <div className="pane-side">
        <section ref={summary} id="shop-summary" tabIndex={-1} className="card shop-summary" aria-label={t("shop.summary")}>
          <h2>{t("shop.summary")}</h2>
          {!hasItems ? <p>{t("shop.emptySummary")}</p> : <>
            <p className="shop-summary-units">{t("shop.units", { n: fmtQty(units) })}</p>
            <ul>{lines.map(line => {
              const product = catalog.find(p => p.id === line.productId)!;
              const name = productText(product, locale).name;
              return <li key={line.productId}>
                <div><strong>{name}</strong><span>{fmtCents(line.lineTotalCents)}</span></div>
                <small>{fmtQtyUnit(line.unit, line.qty, locale)}</small>
                <div className="shop-summary-edit"><QtyStepper product={product} qty={line.qty} setQty={n => setQty(product.id, n)} /><button type="button" aria-label={t("shop.remove", { name })} onClick={() => setQty(product.id, 0)}>×</button></div>
              </li>;
            })}</ul>
            <div className="shop-subtotal"><span>{t("shop.subtotal")}</span><strong>{fmtCents(totalCents)}</strong></div>
            <p className="order-info-note">{t("ordering.subtotal")}</p>
          </>}
        </section>
        <span className="shop-step">{t("shop.stepDelivery")}</span>
        <OrderInformation store={store} locale={locale} choose />
        {/* Some products aren't worth making one of. Say it here, with the fix
            one tap away, instead of letting the server refuse at checkout. */}
        <Collapse open={short.length > 0} gap={COLUMN_GAP}>
          <div
            className="card"
            style={{ padding: "12px 14px", background: "var(--cream-alt)", border: "1px solid rgb(var(--accent-rgb) / .3)", fontSize: 12.5, lineHeight: 1.5, display: "flex", flexDirection: "column", gap: 9 }}
          >
            <div>
              {shortShown.map((p) => (
                <div key={p.id} style={{ marginBottom: 2 }}>
                  {t("store.minQty", { name: productText(p, locale).name, n: fmtQtyUnit(p.unit, minQtyOf(p), locale) })}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {shortShown.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setQty(p.id, minQtyOf(p))}
                  className="btn nac-press"
                  style={{ padding: "8px 12px", fontSize: 12, fontWeight: 700, borderRadius: 999, background: "#fff", border: "1px solid rgb(var(--accent-rgb) / .4)", color: "var(--terracotta)" }}
                >
                  {t("store.minQtyFix", { n: fmtQtyUnit(p.unit, minQtyOf(p), locale), name: productText(p, locale).name })}
                </button>
              ))}
            </div>
          </div>
        </Collapse>

        {/* A half dozen can't go alone. Rather than just blocking, offer the
            cheapest ways out — one tap and the order is valid. */}
        <Collapse open={hasItems && !ruleOk} gap={COLUMN_GAP}>
          <div
            className="card"
            style={{ padding: "12px 14px", background: "var(--cream-alt)", border: "1px solid rgb(var(--accent-rgb) / .3)", fontSize: 12.5, lineHeight: 1.5, display: "flex", flexDirection: "column", gap: 9 }}
          >
            <div>
              <div style={{ fontWeight: 700, marginBottom: 3 }}>{t("store.completeTitle")}</div>
              {t("store.halfRule")}
            </div>
            {completionsShown.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {completionsShown.slice(0, 3).map((c) => {
                  const p = products.find((x) => x.id === c.productId);
                  if (!p) return null;
                  return (
                    <button
                      key={c.productId}
                      onClick={() => setQty(c.productId, (qty[c.productId] || 0) + c.addQty)}
                      className="btn nac-press"
                      style={{ padding: "8px 12px", fontSize: 12, fontWeight: 700, borderRadius: 999, background: "#fff", border: "1px solid rgb(var(--accent-rgb) / .4)", color: "var(--terracotta)" }}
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
        </Collapse>

        {/* Sticky checkout bar */}
        {hasItems && (
          <div
            className="nac-bar-up"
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
            <span className="shop-step">{t("shop.stepContinue")}</span>
            <button
              // Sin sesión, derecho al login con la vuelta puesta: entrar por
              // /app/checkout enseñaría medio segundo una pantalla vacía antes
              // de rebotar. Al volver, el carrito sigue donde estaba.
              onClick={() => router.push(user ? "/app/checkout" : "/login?next=%2Fapp%2Fcheckout")}
              className="btn btn-primary nac-press"
              disabled={!canCheckout || !store.preordersOpen || store.loading || store.error}
              style={{ width: "100%", padding: "16px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 15, opacity: canCheckout ? 1 : 0.5 }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ background: "rgb(var(--cream-rgb) / .18)", borderRadius: 999, padding: "2px 9px", fontSize: 13 }}>
                  {t("shop.units", { n: fmtQty(units) })}
                </span>
                {t("ordering.continue")}
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <AnimatedCents cents={totalCents} />
                <Icon name="arrowRight" size={18} />
              </span>
            </button>
            <p className="order-info-note" style={{ textAlign: "center", marginTop: 8 }}>{t("ordering.subtotal")}</p>
          </div>
        )}
        </div>
      </div>
      {hasItems && <div className="shop-dock"><button className="btn btn-primary" onClick={reviewOrder}><span>{t("shop.review")}<small>{t("shop.units", { n: fmtQty(units) })}</small></span><strong>{fmtCents(totalCents)} →</strong></button></div>}
    </>
  );
}

/** Localized product name + price sub-label (sub has no en column, so light-swap the unit word). */
function productText(p: Product, locale: Locale): { name: string; sub: string } {
  return { name: locale === "en" ? p.nameEn || p.nameEs : p.nameEs, sub: priceLabel(p, locale) };
}

/**
 * Keep the last non-empty list. A <Collapse> is still on screen while it shuts,
 * so without this it would spend the whole closing animation as an empty box.
 */
function useLastNonEmpty<T>(items: T[]): T[] {
  const last = useRef<T[]>(items);
  if (items.length > 0) last.current = items;
  return items.length > 0 ? items : last.current;
}

/**
 * The product photo — the thing being sold, so it gets the tile.
 *
 * It fades in when the file has actually arrived instead of appearing raw
 * mid-decode, and a product with no photo stops being a 40px system emoji
 * adrift in a beige box: warm brand gradient with the mascot watermarked
 * behind it.
 */
function ProductPhoto({ product: p, name }: { product: Product; name: string }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);

  // A cached photo can finish decoding before React attaches onLoad, and then
  // the tile would stay blank forever. Ask the element directly on mount.
  useEffect(() => {
    const img = box.current?.querySelector("img");
    if (img?.complete) setLoaded(true);
  }, []);

  // No photo, or one that didn't load. A dead URL used to leave a broken-image
  // glyph with the alt text spilling out of the tile; the brand backdrop is a
  // better answer than the browser's.
  if (!p.imageUrl || failed) {
    // Stable per product, so a tile doesn't rearrange itself between visits.
    const variant = [...p.id].reduce((a, c) => a + c.charCodeAt(0), 0) % 3;
    return (
      <div className="nac-photo-empty" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
        <span className={`nac-photo-mark${variant ? ` v${variant}` : ""}`}>
          <Mascot size={96} title="" />
        </span>
        <span style={{ position: "relative", fontSize: 38 }}>{p.emoji}</span>
      </div>
    );
  }

  const cls = `nac-photo${loaded ? " is-in" : ""}`;

  return (
    <div ref={box} style={{ position: "absolute", inset: 0 }}>
      {canOptimize(p.imageUrl) ? (
        <Image
          src={p.imageUrl}
          alt={name}
          fill
          sizes="(min-width: 768px) 320px, 50vw"
          className={cls}
          style={{ objectFit: "cover" }}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={p.imageUrl}
          alt={name}
          className={cls}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

/**
 * A product tile: the photo on top, then the name, the price and the stepper.
 * The medialuna is what's being sold, so it gets the room — a 60px thumbnail
 * next to a line of text was showing almost nothing of it.
 */
function ProductCard({
  product: p,
  index,
  qty,
  setQty,
}: {
  product: Product;
  index: number;
  qty: number;
  setQty: (qty: number) => void;
}) {
  const { locale, t } = useI18n();
  const { name, sub } = productText(p, locale);
  const selected = qty > 0;
  const stock = typeof p.stock === "number" ? p.stock : null;
  const soldOut = stock === 0;
  const min = minQtyOf(p);
  return (
    <div
      className={`card nac-rise nac-lift${selected ? " is-on" : ""}`}
      style={{
        padding: 0,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        flex: "none",
        borderColor: selected ? "rgb(var(--accent-rgb) / .4)" : "var(--line)",
        // Capped so the last tile of a long catalog doesn't keep the customer
        // waiting for a decoration.
        "--i": Math.min(index, 5),
      } as React.CSSProperties}
    >
      <div
        style={{
          position: "relative",
          aspectRatio: "3 / 2",
          background: "var(--cream-alt)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        {/* Sold out dims the photo, not the badge that says so — hence the
            wrapper. It also keeps the fade-in's opacity off an inline style,
            which would win over the class and kill it. */}
        <div style={{ position: "absolute", inset: 0, opacity: soldOut ? 0.45 : 1 }}>
          <ProductPhoto product={p} name={name} />
        </div>
        {soldOut && (
          <span
            style={{
              position: "absolute",
              background: "rgb(var(--ink-rgb) / .82)",
              color: "var(--cream)",
              borderRadius: 999,
              padding: "5px 13px",
              fontSize: 11.5,
              fontWeight: 700,
            }}
          >
            {t("store.soldOut")}
          </span>
        )}
        {!soldOut && stock !== null && stock > 0 && stock <= 12 && (
          <span
            style={{
              position: "absolute",
              top: 8,
              left: 8,
              background: "var(--terracotta)",
              color: "#fff",
              borderRadius: 999,
              padding: "3px 9px",
              fontSize: 10.5,
              fontWeight: 700,
            }}
          >
            {t("store.left", { n: stock })}
          </span>
        )}
      </div>

      <div style={{ padding: "10px 11px 11px", display: "flex", flexDirection: "column", gap: 2, flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: 14, lineHeight: 1.25, opacity: soldOut ? 0.55 : 1 }}>{name}</div>
        <div style={{ fontSize: 12, fontWeight: 600, color: "var(--terracotta)", opacity: soldOut ? 0.55 : 1 }}>{sub}</div>
        {!soldOut && (
          <div style={{ fontSize: 11, color: "var(--text-faint)" }}>
            {t("store.minLabel", { n: fmtQtyUnit(p.unit, min, locale) })}
          </div>
        )}
        {!soldOut && allowsHalfDozen(p) && !soloHalfOk(p) && <p className="shop-half-hint">{t("shop.halfHint")}</p>}
        {!soldOut && (
          // Pushed to the bottom so the steppers line up across a row whose
          // names wrap to a different number of lines.
          <div style={{ marginTop: "auto", paddingTop: 9 }}>
            <QtyStepper product={p} qty={qty} setQty={setQty} />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Quantity control: the familiar +/− , stepping by whatever the product allows
 * (half dozens where the owner priced them, whole units otherwise). Tapping the
 * number turns it into a field, so a five-dozen order for an office is one entry
 * instead of thirty taps — the steppers stay compact and the list stays dense.
 */
/**
 * El contador de la tienda. La mecánica —los botones y el número escribible—
 * vive en components/ui/QtyStepper, compartida con el mostrador; lo que cambia
 * aquí son las reglas del CLIENTE: el mínimo del producto y el stock.
 */
function QtyStepper({ product: p, qty, setQty }: { product: Product; qty: number; setQty: (qty: number) => void }) {
  const { t } = useI18n();
  const stock = typeof p.stock === "number" ? p.stock : null;
  return (
    <SharedQtyStepper
      qty={qty}
      onChange={setQty}
      step={allowsHalfDozen(p) ? 0.5 : 1}
      ceiling={Math.min(MAX_QTY, stock ?? MAX_QTY)}
      snap={(n) => snapQty(p, n)}
      stepDown={(q, st) => stepDown(p, q, st)}
      firstStep={minQtyOf(p)}
      rolling
      labels={{
        add: t("common.add"),
        subtract: t("common.subtract"),
        type: t("store.otherQtyPrompt"),
        done: t("store.otherQtyDone"),
      }}
    />
  );
}


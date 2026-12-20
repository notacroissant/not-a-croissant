"use client";

import { useEffect, useRef, useState } from "react";
import FrozenArtwork from "@/components/FrozenArtwork";
import { FulfillmentInfo } from "@/components/OrderInformation";
import DeliveryPlan from "@/components/DeliveryPlan";
import { OrderSupport } from "@/components/portal/OrderWhatsAppButton";
import SharedQtyStepper from "@/components/ui/QtyStepper";
import { HalfHint, BakingGuide } from "@/components/ProductNotes";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { fmtCents, fmtQty, fmtQtyUnit } from "@/lib/format";
import { allowsHalfDozen, belowMinimum, completionOptions, halfDozenRuleOk, MAX_QTY, minQtyOf, priceLabel, productName, snapQty, storefrontHalfOk, stepDown } from "@/lib/catalog";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/context/I18nContext";
import type { Locale } from "@/lib/i18n";
import { useStoreConfig } from "@/components/useStoreConfig";
import { needsAction } from "@/lib/orderState";
import { canOptimize } from "@/lib/imageHost";
import Mascot from "@/components/Mascot";
import AppHeader from "@/components/ui/AppHeader";
import TabBar from "@/components/portal/TabBar";
import Icon from "@/components/ui/Icon";
import AnimatedCents from "@/components/ui/Animated";
import Collapse from "@/components/ui/Collapse";
import { preparationFor, type Preparation } from "@/lib/kitchen";
import "./shop.css";
import type { Order, Product } from "@/lib/types";

/** The gap of the column the notices live in — see .nac-collapse in globals.css. */
const COLUMN_GAP = 12;

export default function Shop({ heroUrl }: { heroUrl: string }) {
  const { qty, setQty, totalCents, hasItems, catalog, lines, preparations } = useCart();
  const products = catalog.filter((p) => p.active !== false);
  const { user } = useAuth();
  const { locale, setLocale, t } = useI18n();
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
  const reviewOrder = () => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    summary.current?.scrollIntoView({ block: "start", behavior: reducedMotion ? "auto" : "smooth" });
    summary.current?.focus({ preventScroll: true });
  };

  const availableGroups = groups.map(g => g.id).join(",");
  useEffect(() => {
    if (category !== "all" && !availableGroups.split(",").includes(category)) setCategory("all");
  }, [category, availableGroups]);


  // The checkout separately checks the minimum for delivery.
  const ruleOk = halfDozenRuleOk(
    products.map((p) => ({ qty: qty[p.id] || 0, dozenFactor: p.dozenFactor, soloOk: storefrontHalfOk(p) }))
  );
  // What the customer could add to get there — empty when the cart is already fine.
  const completions = ruleOk ? [] : completionOptions(products, qty);
  // Products in the cart below their own minimum (the pastry cream goes in threes).
  const short = belowMinimum(products, qty);
  const canCheckout = ruleOk && short.length === 0;
  const checkoutDisabled = !canCheckout || !store.preordersOpen || store.loading || store.error;
  const checkoutAction = (
    <>
      <div className="shop-checkout-total">
        <span>{t("shop.subtotal")}</span>
        <strong><AnimatedCents cents={totalCents} /></strong>
      </div>
      <button
        type="button"
        onClick={() => router.push("/app/checkout")}
        className="btn btn-primary nac-press shop-checkout-button"
        disabled={checkoutDisabled}
      >
        {t("ordering.continue")}
        <Icon name="arrowRight" size={18} />
      </button>
    </>
  );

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
        tone="brand"
        center={<TabBar placement="header" />}
        right={<div className="shop-header-actions">
          <button type="button" className="shop-language" onClick={() => setLocale(locale === "en" ? "es" : "en")} aria-label={locale === "en" ? "Cambiar a español" : "Switch to English"}>
            {locale === "en" ? "ES" : "EN"}
          </button>
          <button type="button" className="btn shop-cart-button" onClick={reviewOrder} aria-label={t("shop.review")}>
            <Icon name="bag" size={21} />
            <span className="shop-cart-label">{t("shop.summary")}</span>
            {hasItems && <span className="shop-cart-count">{fmtQty(units)}</span>}
          </button>
        </div>}
      />
      <main className={`shop-scroll${hasItems ? " has-order" : ""}`}>
        <section className="shop-hero shop-hero--compact" aria-labelledby="shop-title">
          <div className="shop-hero-inner">
            <div className="shop-hero-copy">
              <span className="shop-eyebrow">NOT A CROISSANT · NEW YORK</span>
              <h1 id="shop-title">{t("shop.choose")}</h1>
              <a href="#shop-products" className="shop-hero-link">{locale === "es" ? "Ver variedades y precios" : "View varieties and prices"} <Icon name="chevronDown" size={16} /></a>
            </div>
            <HeroPhoto src={heroUrl} />
          </div>
        </section>
        <div className="shop-availability"><DeliveryPlan locale={locale} /></div>
        <div className="shop-layout">
          <div id="shop-products" className="shop-catalog" tabIndex={-1}>
            {!store.loading && !store.error && !store.preordersOpen && (
              <details className="shop-status">
                <summary><Icon name="moon" size={15} /><strong>{t("store.closedTitle")}</strong><span>{t("shop.readNotice")}</span><Icon name="chevronRight" size={15} /></summary>
                <p>{store.closedMessage}</p>
              </details>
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

        <div className="shop-order-section">
        <div className="shop-cart">
        <section ref={summary} id="shop-summary" tabIndex={-1} className="card shop-summary" aria-label={t("shop.summary")}>
          <div className="shop-summary-heading">
            <h2><Icon name="bag" size={21} />{t("shop.summary")}</h2>
            {hasItems && <span>{t("shop.units", { n: fmtQty(units) })}</span>}
          </div>
          {!hasItems ? <p>{t("shop.emptySummary")}</p> : <>
            <ul>{lines.map(line => {
              const product = catalog.find(p => p.id === line.productId)!;
              const name = productText(product, locale).name;
              return <li key={line.productId}>
                <div className="shop-summary-line"><strong>{name}</strong><span>{fmtCents(line.lineTotalCents)}</span></div>
                <div className="shop-summary-edit">
                  <small>{fmtQtyUnit(line.unit, line.qty, locale)}</small>
                  <div className="shop-summary-stepper"><QtyStepper product={product} qty={line.qty} setQty={n => setQty(product.id, n)} compact /></div>
                  <button type="button" aria-label={t("shop.remove", { name })} onClick={() => setQty(product.id, 0)}><Icon name="x" size={18} /></button>
                </div>
              </li>;
            })}</ul>
            <div className="shop-subtotal"><span>{t("shop.subtotal")}</span><strong>{fmtCents(totalCents)}</strong></div>
            <p className="order-info-note">{t("ordering.subtotal")}</p>
          </>}
        </section>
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

        </div>
        <details className="shop-delivery">
          <summary><Icon name="truck" size={21} /><div><strong>{t("ordering.details")}</strong><span>{t("shop.deliveryHint")}</span></div><Icon name="chevronRight" size={18} /></summary>
          <details className="order-info"><summary>{locale === "en" ? "Pickup & delivery details" : "Detalles de retiro y delivery"}</summary><FulfillmentInfo store={store} locale={locale} /></details>
        </details>
        </div>
        <details className="order-info">
          <summary>{locale === "en" ? "Need help with an order?" : "¿Necesitas ayuda con un pedido?"}</summary>
          <OrderSupport locale={locale} compact />
        </details>
        <footer className="shop-footer"><strong>NOT A CROISSANT™</strong><span>{t("shop.footerLine")}</span><Link href="/">{t("nav.site")} <Icon name="arrowRight" size={14} /></Link></footer>
        </div>
      </main>
      {hasItems && <div className="shop-dock"><div className="shop-dock-inner"><button type="button" className="shop-dock-review" onClick={reviewOrder}>{t("shop.review")} <span>{t("shop.units", { n: fmtQty(units) })}</span></button>{checkoutAction}</div></div>}
    </>
  );
}

/** Localized product name + price sub-label (sub has no en column, so light-swap the unit word). */
function productText(p: Product, locale: Locale): { name: string; sub: string } {
  return { name: productName(p, locale), sub: priceLabel(p, locale) };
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
 * mid-decode. A failed image collapses cleanly into a typographic product card.
 */
function ProductPhoto({ product: p, name, onFailed }: { product: Product; name: string; onFailed: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);

  // A cached photo can finish decoding before React attaches onLoad, and then
  // the tile would stay blank forever. Ask the element directly on mount.
  useEffect(() => {
    const img = box.current?.querySelector("img");
    if (img?.complete) setLoaded(true);
  }, []);

  if (!p.imageUrl) return null;

  const cls = `nac-photo${loaded ? " is-in" : ""}`;

  return (
    <div ref={box} style={{ position: "absolute", inset: 0 }}>
      {canOptimize(p.imageUrl) ? (
        <Image
          src={p.imageUrl}
          alt={name}
          fill
          sizes="(min-width: 1000px) 400px, (min-width: 640px) 45vw, 35vw"
          className={cls}
          style={{ objectFit: "cover" }}
          onLoad={() => setLoaded(true)}
          onError={onFailed}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={p.imageUrl}
          alt={name}
          className={cls}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
          onLoad={() => setLoaded(true)}
          onError={onFailed}
        />
      )}
    </div>
  );
}

/**
 * A product tile: the photo on top, then the name, the price and the stepper.
 * Products without an uploaded photograph use a compact typographic card.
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
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const hasPhoto = !!p.imageUrl && p.imageUrl !== failedUrl;
  const stock = typeof p.stock === "number" ? p.stock : null;
  const soldOut = stock === 0;
  const min = minQtyOf(p);
  return (
    <div
      className={`card shop-product nac-rise${selected ? " is-on" : ""}${hasPhoto ? " has-photo" : " without-photo"}`}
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
      {!hasPhoto && p.id === "cz" && <div className="shop-product-photo"><FrozenArtwork locale={locale} /></div>}
      {!hasPhoto && p.id !== "cz" && <div className="shop-product-placeholder">
        <span className="shop-product-placeholder-mark" aria-hidden="true" />
        <span>{t("shop.photoUnavailable")}</span>
      </div>}
      {hasPhoto && <div className="shop-product-photo">
        {/* Sold out dims the photo, not the badge that says so — hence the
            wrapper. It also keeps the fade-in's opacity off an inline style,
            which would win over the class and kill it. */}
        <div style={{ position: "absolute", inset: 0, opacity: soldOut ? 0.45 : 1 }}>
          <ProductPhoto product={p} name={name} onFailed={() => setFailedUrl(p.imageUrl || null)} />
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
      </div>}

      <div className="shop-product-body">
        <div className="shop-product-kicker"><span>{String(index + 1).padStart(2, "0")}</span><span>{soldOut ? t("store.soldOut") : stock !== null && stock > 0 && stock <= 12 ? t("store.left", { n: stock }) : t("ordering.storeBadge")}</span></div>
        <h3 style={{ opacity: soldOut ? 0.55 : 1 }}>{name}</h3>
        <div className="shop-product-price" style={{ opacity: soldOut ? 0.55 : 1 }}>{sub}</div>
        {!soldOut && (
          <div className="shop-product-minimum">
            {t("store.minLabel", { n: fmtQtyUnit(p.unit, min, locale) })}
          </div>
        )}
        {!soldOut && <HalfHint product={p} locale={locale} className="shop-half-hint" />}
        {p.id === "cz" && <BakingGuide locale={locale} />}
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
function QtyStepper({ product: p, qty, setQty, compact = false }: { product: Product; qty: number; setQty: (qty: number) => void; compact?: boolean }) {
  const { locale, t } = useI18n();
  const controls = useRef<HTMLDivElement>(null);
  const justAdded = useRef(false);
  useEffect(() => {
    if (justAdded.current && qty > 0) {
      controls.current?.querySelector<HTMLButtonElement>("button:last-child")?.focus({ preventScroll: true });
      justAdded.current = false;
    }
  }, [qty]);
  const stock = typeof p.stock === "number" ? p.stock : null;
  if (!compact && qty === 0) return <button type="button" className="shop-add" disabled={minQtyOf(p) > Math.min(MAX_QTY, stock ?? MAX_QTY)} aria-label={`${t("common.add")} ${productText(p, locale).name}`} onClick={() => { justAdded.current = true; setQty(minQtyOf(p)); }}>
    {t("shop.add")} <Icon name="plus" size={17} />
  </button>;
  return (
    <div ref={controls}><SharedQtyStepper
      qty={qty}
      onChange={setQty}
      step={allowsHalfDozen(p) ? 0.5 : 1}
      ceiling={Math.min(MAX_QTY, stock ?? MAX_QTY)}
      snap={(n) => snapQty(p, n)}
      stepDown={(q, st) => stepDown(p, q, st)}
      firstStep={minQtyOf(p)}
      size={compact ? 36 : 30}
      name={productText(p, locale).name}
      rolling
      labels={{
        add: t("common.add"),
        subtract: t("common.subtract"),
        type: t("store.otherQtyPrompt"),
        done: t("store.otherQtyDone"),
      }}
    /></div>
  );
}

function HeroPhoto({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <div className="shop-hero-art" aria-hidden="true"><Icon name="medialuna" size={200} stroke={.7} /></div>;
  return <div className="shop-hero-photo">
    {canOptimize(src)
      ? <Image src={src} alt="Medialunas de NOT A CROISSANT" fill sizes="(min-width: 768px) 140px, 80px" style={{ objectFit: "cover" }} onError={() => setFailed(true)} />
      // eslint-disable-next-line @next/next/no-img-element
      : <img src={src} alt="Medialunas de NOT A CROISSANT" fetchPriority="high" onError={() => setFailed(true)} />}
  </div>;
}

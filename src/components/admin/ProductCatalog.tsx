"use client";

import { useEffect, useRef, useState } from "react";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import {
  CATALOG_BY_ID,
  buildCatalog,
  hasWholesalePrice,
  priceLabel,
  reglaDeVenta,
  stockQty,
  wholesaleView,
} from "@/lib/catalog";
import { priceWarnings } from "@/lib/priceWarnings";
import { fmtCents, fmtQty, parseQty } from "@/lib/format";
import { uploadImage } from "@/lib/uploadImage";
import HelpTip from "@/components/ui/HelpTip";
import { IconLabel } from "@/components/ui/Icon";
import type { Product } from "@/lib/types";

interface ProductActions {
  save: (patch: Record<string, unknown>) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  saveConfig: (patch: Record<string, unknown>) => Promise<boolean>;
}

export function ProductosTab({
  actions,
  canPrice,
}: {
  actions: ProductActions;
  canPrice: boolean;
}) {
  const [docs, setDocs] = useState<Record<string, Record<string, unknown>>>({});

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, "products"),
      (snap) => {
        const next: Record<string, Record<string, unknown>> = {};
        snap.forEach((d) => (next[d.id] = d.data()));
        setDocs(next);
      },
      () => setDocs({}),
    );
    return unsub;
  }, []);

  const products = buildCatalog(docs);

  return (
    <>
      {/* Las fichas de producto también en dos columnas en un monitor: son
          largas —nombre, precios, mayorista, stock, mínimo— y una debajo de
          otra a 1200px de ancho es medio metro de scroll por cambiar un precio. */}
      <div className="admin-2col">
        {products.map((p) => (
          <ProductRow
            key={p.id}
            product={p}
            actions={actions}
            isCore={!!CATALOG_BY_ID[p.id]}
            canPrice={canPrice}
          />
        ))}
      </div>

      {canPrice && <AddProductForm onSave={actions.save} />}
    </>
  );
}

function PriceField({
  label,
  help,
  value,
  onChange,
  valid,
  placeholder,
  optional,
}: {
  label: string;
  help: string;
  value: string;
  onChange: (v: string) => void;
  valid: boolean;
  placeholder?: string;
  optional?: boolean;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span
        style={{
          flex: 1,
          fontSize: 12.5,
          color: "rgb(var(--ink-rgb) / .7)",
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
        }}
      >
        {label}
        <HelpTip align="left" text={help} />
      </span>
      <span
        style={{ fontSize: 14, fontWeight: 700, color: valid ? "var(--ink)" : "var(--terracotta)" }}
      >
        $
      </span>
      <input
        className="field"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        style={{
          maxWidth: 92,
          padding: "8px 10px",
          fontSize: 13.5,
          textAlign: "right",
          borderColor: valid ? undefined : "var(--terracotta)",
        }}
      />
      {optional && (
        <span style={{ fontSize: 10.5, color: "var(--text-faint)", width: 46 }}>opcional</span>
      )}
      {!optional && <span style={{ width: 46 }} />}
    </div>
  );
}

function ProductRow({
  product,
  actions,
  isCore,
  canPrice,
}: {
  product: Product;
  actions: ProductActions;
  isCore: boolean;
  canPrice: boolean;
}) {
  const [dollars, setDollars] = useState((product.priceCents / 100).toString());
  const [active, setActive] = useState(product.active);
  // Stock as text: "" = unlimited, "0" = sold out.
  const [stockStr, setStockStr] = useState(
    typeof product.stock === "number" ? String(product.stock) : "",
  );
  // Per-dozen price for unit products ("" = no dozen deal).
  const [dzStr, setDzStr] = useState(
    typeof product.dozenPriceCents === "number" ? (product.dozenPriceCents / 100).toString() : "",
  );
  // Per-HALF-dozen price for dozen products ("" = only whole dozens in the shop).
  const [hdStr, setHdStr] = useState(
    typeof product.halfDozenPriceCents === "number"
      ? (product.halfDozenPriceCents / 100).toString()
      : "",
  );
  // La segunda lista de precios: lo que paga un mayorista ("" = no tiene, y al
  // por mayor se le cobra el de siempre).
  const [wsStr, setWsStr] = useState(
    typeof product.wholesalePriceCents === "number"
      ? (product.wholesalePriceCents / 100).toString()
      : "",
  );
  const [wsDzStr, setWsDzStr] = useState(
    typeof product.wholesaleDozenPriceCents === "number"
      ? (product.wholesaleDozenPriceCents / 100).toString()
      : "",
  );
  // Smallest amount a customer may order ("" or 1 = no minimum).
  const [minStr, setMinStr] = useState(
    typeof product.minQty === "number" && product.minQty > 0 ? fmtQty(product.minQty) : "",
  );
  // What the product is CALLED. The API always accepted these; the form just
  // never showed them, so the catalog was effectively read-only except photos.
  const [nameEs, setNameEs] = useState(product.nameEs);
  const [nameEn, setNameEn] = useState(product.nameEn);
  // Kept only so the "this is covering your price" warning disappears the
  // moment you clear it. There is no input for it any more: it replaces the
  // whole price line in the shop while the cart keeps charging the numbers,
  // which is a way to advertise one price and charge another.
  const [sub, setSub] = useState(product.sub ?? "");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const [imgErr, setImgErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDollars((product.priceCents / 100).toString());
    setActive(product.active);
    setStockStr(typeof product.stock === "number" ? String(product.stock) : "");
    setDzStr(
      typeof product.dozenPriceCents === "number" ? (product.dozenPriceCents / 100).toString() : "",
    );
    setHdStr(
      typeof product.halfDozenPriceCents === "number"
        ? (product.halfDozenPriceCents / 100).toString()
        : "",
    );
    setWsStr(
      typeof product.wholesalePriceCents === "number"
        ? (product.wholesalePriceCents / 100).toString()
        : "",
    );
    setWsDzStr(
      typeof product.wholesaleDozenPriceCents === "number"
        ? (product.wholesaleDozenPriceCents / 100).toString()
        : "",
    );
    setNameEs(product.nameEs);
    setNameEn(product.nameEn);
    setSub(product.sub ?? "");
  }, [
    product.priceCents,
    product.active,
    product.stock,
    product.dozenPriceCents,
    product.halfDozenPriceCents,
    product.wholesalePriceCents,
    product.wholesaleDozenPriceCents,
    product.nameEs,
    product.nameEn,
    product.sub,
  ]);

  const stockVal: number | null =
    stockStr.trim() === "" ? null : Math.max(0, stockQty(product.unit, Number(stockStr)));
  const stockDirty = stockVal !== (typeof product.stock === "number" ? product.stock : null);
  const validStock =
    stockStr.trim() === "" || (Number.isFinite(Number(stockStr)) && Number(stockStr) >= 0);
  const dzVal: number | null = dzStr.trim() === "" ? null : Math.round(parseFloat(dzStr) * 100);
  const dzDirty =
    dzVal !== (typeof product.dozenPriceCents === "number" ? product.dozenPriceCents : null);
  const validDz =
    dzStr.trim() === "" || (Number.isFinite(parseFloat(dzStr)) && parseFloat(dzStr) > 0);
  // "½" is the whole point for a dozen product, so accept it as typed as well
  // as "0.5" or ",5" — the owner shouldn't have to know which one we parse.
  const minEmpty = minStr.trim() === "";
  const minNum = parseQty(minStr);
  const minVal: number | null = minEmpty ? null : Math.max(0, minNum);
  const validMin = minEmpty || (Number.isFinite(minNum) && minNum >= 0);
  const minDirty =
    minVal !== (typeof product.minQty === "number" && product.minQty > 0 ? product.minQty : null);
  const hdVal: number | null = hdStr.trim() === "" ? null : Math.round(parseFloat(hdStr) * 100);
  const hdDirty =
    hdVal !==
    (typeof product.halfDozenPriceCents === "number" ? product.halfDozenPriceCents : null);
  const validHd =
    hdStr.trim() === "" || (Number.isFinite(parseFloat(hdStr)) && parseFloat(hdStr) > 0);
  const wsVal: number | null = wsStr.trim() === "" ? null : Math.round(parseFloat(wsStr) * 100);
  const wsDirty =
    wsVal !==
    (typeof product.wholesalePriceCents === "number" ? product.wholesalePriceCents : null);
  const validWs =
    wsStr.trim() === "" || (Number.isFinite(parseFloat(wsStr)) && parseFloat(wsStr) > 0);
  const wsDzVal: number | null =
    wsDzStr.trim() === "" ? null : Math.round(parseFloat(wsDzStr) * 100);
  const wsDzDirty =
    wsDzVal !==
    (typeof product.wholesaleDozenPriceCents === "number"
      ? product.wholesaleDozenPriceCents
      : null);
  const validWsDz =
    wsDzStr.trim() === "" || (Number.isFinite(parseFloat(wsDzStr)) && parseFloat(wsDzStr) > 0);
  const textDirty = nameEs.trim() !== product.nameEs || nameEn.trim() !== product.nameEn;
  const dirty =
    Math.round(parseFloat(dollars) * 100) !== product.priceCents ||
    active !== product.active ||
    stockDirty ||
    dzDirty ||
    hdDirty ||
    minDirty ||
    textDirty ||
    wsDirty ||
    wsDzDirty;
  const validPrice = Number.isFinite(parseFloat(dollars)) && parseFloat(dollars) > 0;

  const validName = nameEs.trim() !== "";

  // What the shop would print if you saved right now — built with the very
  // same priceLabel() the shop calls, so the two can't drift apart.
  const typed: Product = {
    ...product,
    sub: "",
    priceCents: validPrice ? Math.round(parseFloat(dollars) * 100) : product.priceCents,
    halfDozenPriceCents: validHd ? hdVal : (product.halfDozenPriceCents ?? null),
    dozenPriceCents: validDz ? dzVal : (product.dozenPriceCents ?? null),
  };
  const preview = priceLabel(typed);
  const warnings = priceWarnings(typed);
  // La misma vista previa, pero de la lista mayorista — construida con la
  // MISMA wholesaleView() que usa el pedido, para que lo que se lee aquí sea
  // lo que se va a cobrar.
  const typedWs: Product = {
    ...typed,
    wholesalePriceCents: validWs ? wsVal : null,
    wholesaleDozenPriceCents: validWsDz ? wsDzVal : null,
  };
  const wsPreview = hasWholesalePrice(typedWs) ? priceLabel(wholesaleView(typedWs)) : "";

  async function save() {
    if (
      !validPrice ||
      !validStock ||
      !validDz ||
      !validHd ||
      !validMin ||
      !validName ||
      !validWs ||
      !validWsDz
    )
      return;
    setBusy(true);
    setSaved(false);
    try {
      if (
        await actions.save({
          id: product.id,
          priceCents: Math.round(parseFloat(dollars) * 100),
          active,
          ...(stockDirty ? { stock: stockVal } : {}),
          dozenPriceCents: dzVal,
          halfDozenPriceCents: hdVal,
          wholesalePriceCents: wsVal,
          wholesaleDozenPriceCents: wsDzVal,
          minQty: minVal,
          nameEs: nameEs.trim(),
          // Falls back to the Spanish name so an English customer never sees a
          // blank where a product should be.
          nameEn: nameEn.trim() || nameEs.trim(),
        })
      ) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } finally {
      setBusy(false);
    }
  }

  /** Drop the free-text line that's covering this product's real price. */
  async function clearSub() {
    setBusy(true);
    try {
      if (await actions.save({ id: product.id, sub: "" })) {
        setSub("");
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } finally {
      setBusy(false);
    }
  }

  async function onImage(f: File | null) {
    if (!f) return;
    setImgBusy(true);
    setImgErr("");
    try {
      const ext =
        (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const url = await uploadImage(`product-images/${product.id}/photo.${ext}`, f);
      await actions.save({ id: product.id, imageUrl: url });
    } catch (e) {
      setImgErr((e as Error).message);
    } finally {
      setImgBusy(false);
    }
  }

  async function remove() {
    if (!confirm(`¿Borrar "${product.nameEs}"?`)) return;
    await actions.remove(product.id);
  }

  return (
    <div className="card" style={{ padding: "14px 16px", flex: "none", opacity: active ? 1 : 0.6 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button
          onClick={() => fileRef.current?.click()}
          title="Cambiar imagen"
          style={{
            width: 44,
            height: 44,
            borderRadius: 10,
            border: "1px solid rgb(var(--ink-rgb) / .15)",
            background: "var(--cream-alt)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 22,
            overflow: "hidden",
            flex: "none",
            cursor: "pointer",
          }}
        >
          {imgBusy ? (
            "…"
          ) : product.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.imageUrl}
              alt={product.nameEs}
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          ) : (
            product.emoji
          )}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={(e) => onImage(e.target.files?.[0] ?? null)}
        />
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{nameEs.trim() || product.nameEs}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
            Toca la foto para cambiarla
          </div>
        </div>
        <button
          onClick={() => setActive((a) => !a)}
          className="btn"
          style={{
            background: active ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .12)",
            color: active ? "#fff" : "var(--text-faint)",
            padding: "6px 12px",
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          {active ? "Activo" : "Oculto"}
        </button>
        <HelpTip
          align="right"
          text="“Oculto” saca el producto de la tienda sin borrarlo. Útil cuando se agota algo por un tiempo."
        />
      </div>
      {imgErr && (
        <div style={{ fontSize: 11, color: "var(--terracotta)", marginTop: 6 }}>{imgErr}</div>
      )}

      {/* What it's called. Editors change how the shop reads; only the owner
          changes what it costs — the price fields below are gated separately. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 12 }}>
        <span
          style={{
            fontSize: 11.5,
            color: "var(--text-faint)",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          Nombre
          <HelpTip text="Como se llama el producto en la tienda, en el checkout, en la lista de horneada y en los mails. Cambialo cuando quieras: los pedidos viejos conservan el nombre que tenían cuando se hicieron." />
        </span>
        <input
          className="field"
          value={nameEs}
          onChange={(e) => setNameEs(e.target.value)}
          placeholder="Clásicas fresh"
          aria-label="Nombre del producto"
          style={{ padding: "9px 12px", fontSize: 13 }}
        />
        {!validName && (
          <span style={{ fontSize: 11, color: "var(--terracotta)" }}>
            El nombre no puede quedar vacío.
          </span>
        )}

        <span
          style={{
            fontSize: 11.5,
            color: "var(--text-faint)",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          Nombre en inglés
          <HelpTip text="Lo que ve quien tiene la app en inglés. Si lo dejas vacío se usa el nombre en español, así nunca queda un producto sin nombre." />
        </span>
        <input
          className="field"
          value={nameEn}
          onChange={(e) => setNameEn(e.target.value)}
          placeholder={nameEs.trim() || "Fresh classic"}
          aria-label="Nombre en inglés"
          style={{ padding: "9px 12px", fontSize: 13 }}
        />
      </div>

      {/* A price the owner can't see is a price they can't fix. `sub` overrides
          the whole price line, so when one is set it gets said out loud with a
          one-tap way out — the input that used to write it is gone. */}
      {sub ? (
        <div
          style={{
            marginTop: 12,
            color: "var(--terracotta)",
            background: "rgb(var(--accent-rgb) / .08)",
            border: "1px solid rgb(var(--accent-rgb) / .28)",
            borderRadius: 10,
            padding: "10px 12px",
            fontSize: 12.5,
            lineHeight: 1.5,
          }}
        >
          <b>
            <IconLabel name="alert" size={13}>
              Este producto tiene un texto propio que tapa el precio.
            </IconLabel>
          </b>
          <div style={{ marginTop: 3 }}>
            En la tienda el cliente ve «{sub}» en vez de tus precios.
          </div>
          {canPrice ? (
            <button
              onClick={clearSub}
              className="btn"
              disabled={busy}
              style={{
                marginTop: 8,
                padding: "7px 12px",
                fontSize: 12,
                background: "#fff",
                border: "1px solid var(--terracotta)",
                color: "var(--terracotta)",
                fontWeight: 700,
              }}
            >
              {busy ? "..." : "Quitarlo y mostrar el precio"}
            </button>
          ) : (
            <div style={{ marginTop: 5, fontStyle: "italic" }}>
              Pídele a una admin que lo saque.
            </div>
          )}
        </div>
      ) : null}

      {/* ── Precios ──────────────────────────────────────────────────────
          One labelled row per field, each naming its unit. The old layout had
          a bare "$" that meant the price of a DOZEN on clásicas and the price
          of ONE medialuna on rellenas, with nothing on screen saying which —
          and typing into the wrong one silently mispriced the product. */}
      {canPrice && (
        <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 9 }}>
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              letterSpacing: ".08em",
              textTransform: "uppercase",
              color: "var(--text-faint)",
            }}
          >
            Precios
          </div>

          <PriceField
            label={product.unit === "dozen" ? "Precio de la docena" : "Precio de una unidad"}
            help={
              product.unit === "dozen"
                ? "Este producto se vende POR DOCENA, así que aquí va lo que sale la docena entera (12 medialunas), no lo que sale una."
                : "Este producto se vende POR UNIDAD, así que aquí va lo que sale UNA medialuna, no la docena. El precio de la docena, si le haces precio especial, va en el campo de abajo."
            }
            value={dollars}
            onChange={setDollars}
            valid={validPrice}
          />

          {product.unit === "dozen" && (
            <PriceField
              label="Precio de la ½ docena"
              help="Lo que sale media docena (6 medialunas). Ponerlo es lo que habilita la opción “½ doc” en la tienda; déjalo vacío y solo se venden docenas enteras. No se calcula solo: el precio lo eliges tú."
              value={hdStr}
              onChange={setHdStr}
              valid={validHd}
              placeholder="—"
              optional
            />
          )}

          {product.unit === "unit" && (
            <PriceField
              label="Precio de la docena (12 unidades)"
              help="Precio especial por llevar 12. Ej.: la unidad $4.75 pero la docena $50 — el cliente paga $50 por cada 12 y el precio de unidad por las sueltas. Vacío = sin precio especial, se cobran 12 × el precio de unidad."
              value={dzStr}
              onChange={setDzStr}
              valid={validDz}
              placeholder="—"
              optional
            />
          )}

          {/* The one thing that makes the fields above unambiguous: the exact
              line the shop will print, built with the same priceLabel() the
              shop uses, updating as you type. */}
          <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "9px 12px" }}>
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                letterSpacing: ".06em",
                textTransform: "uppercase",
                color: "var(--text-faint)",
              }}
            >
              Así lo ve el cliente
            </div>
            <div
              style={{ fontSize: 13.5, fontWeight: 700, color: "var(--terracotta)", marginTop: 3 }}
            >
              {preview || "—"}
            </div>
          </div>

          {/* Warn, never block: the owner may have a reason. */}
          {warnings.map((w) => (
            <div key={w} style={{ fontSize: 12, color: "var(--terracotta)", lineHeight: 1.45 }}>
              <IconLabel name="alert" size={12}>
                {w}
              </IconLabel>
            </div>
          ))}

          {/* ── Precio mayorista ───────────────────────────────────────
              La segunda lista. Va aquí y no en una pantalla aparte porque es
              el mismo precio contado para otro cliente, y es donde uno lo
              busca cuando piensa "¿cuánto le cobro al café?". */}
          <div
            style={{
              marginTop: 6,
              paddingTop: 12,
              borderTop: "1px dashed rgb(var(--ink-rgb) / .18)",
              display: "flex",
              flexDirection: "column",
              gap: 9,
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                letterSpacing: ".08em",
                textTransform: "uppercase",
                color: "var(--text-faint)",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                Precio mayorista
                <HelpTip
                  align="left"
                  text="Lo que paga un cliente al por mayor (un café, un negocio). No sale en la tienda: sólo se usa cuando marcas un pedido manual como “Mayorista”. Si lo dejas vacío, a los mayoristas se les cobra el precio de siempre por este producto."
                />
              </span>
            </div>

            <PriceField
              label={product.unit === "dozen" ? "Mayorista · la docena" : "Mayorista · una unidad"}
              help={
                product.unit === "dozen"
                  ? "Lo que le sale la docena entera a un mayorista. Vacío = le cobras el precio normal."
                  : "Lo que le sale UNA medialuna a un mayorista. Vacío = le cobras el precio normal."
              }
              value={wsStr}
              onChange={setWsStr}
              valid={validWs}
              placeholder="—"
              optional
            />

            {product.unit === "unit" && (
              <PriceField
                label="Mayorista · la docena (12 unidades)"
                help="Precio mayorista por llevar 12. Vacío = se cobran 12 × el precio mayorista de unidad."
                value={wsDzStr}
                onChange={setWsDzStr}
                valid={validWsDz}
                placeholder="—"
                optional
              />
            )}

            {wsPreview ? (
              <div
                style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "9px 12px" }}
              >
                <div
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    letterSpacing: ".06em",
                    textTransform: "uppercase",
                    color: "var(--text-faint)",
                  }}
                >
                  Así lo paga un mayorista
                </div>
                <div
                  style={{
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: "var(--terracotta)",
                    marginTop: 3,
                  }}
                >
                  {wsPreview}
                </div>
                {product.unit === "dozen" &&
                  validHd &&
                  (hdVal ?? product.halfDozenPriceCents ?? 0) > 0 && (
                    <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 3 }}>
                      La ½ docena mayorista sale a la mitad de la docena mayorista.
                    </div>
                  )}
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: "var(--text-faint)", lineHeight: 1.45 }}>
                Sin precio mayorista: a un pedido mayorista se le cobra {fmtCents(typed.priceCents)}{" "}
                igual que a todos.
              </div>
            )}
          </div>
        </div>
      )}

      <div
        style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, flexWrap: "wrap" }}
      >
        <span
          style={{
            fontSize: 11.5,
            color: "var(--text-faint)",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          Stock
          <HelpTip text="Cuántas unidades quedan a la venta. Al llegar a 0 la tienda muestra “Agotado”. Vacío = sin límite. Se descuenta solo con cada pedido." />
        </span>
        <input
          className="field"
          inputMode="decimal"
          placeholder="∞"
          value={stockStr}
          onChange={(e) => setStockStr(e.target.value)}
          style={{ maxWidth: 64 }}
        />
        <span
          style={{
            fontSize: 11.5,
            color: "var(--text-faint)",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          {product.unit === "dozen" ? "Mínimo (doc)" : "Mínimo (u)"}
          <HelpTip
            text={
              product.unit === "dozen"
                ? "La cantidad más chica que un cliente puede pedir, en docenas. Escribe “½” y la media docena se puede vender sola, sin tener que completar la docena con otro producto. Escribe “1” y solo se venden docenas enteras (desaparece la opción ½ de la tienda). Vacío = como hasta ahora: se puede elegir ½, pero el pedido tiene que sumar una docena entre productos. Desde “Pedido manual” tú cargas lo que quieras igual."
                : "La cantidad más chica que un cliente puede pedir, en unidades. Sirve para lo que no rinde hacer de a uno — la crema pastelera va de a 3 porque la crema la hacen ustedes. La tienda no lo deja pedir por debajo y se lo explica. Vacío = sin mínimo. Desde “Pedido manual” tú cargas lo que quieras igual."
            }
          />
        </span>
        <input
          className="field"
          inputMode="decimal"
          // Vacío tiene que PARECER vacío: con un "½" gris dentro, el campo sin
          // poner se leía igual que el campo puesto — y son dos reglas de venta
          // distintas. La frase de debajo dice cuál rige.
          placeholder="—"
          value={minStr}
          onChange={(e) => setMinStr(e.target.value)}
          style={{ maxWidth: 64 }}
        />
        <button
          onClick={save}
          className="btn btn-primary"
          disabled={
            busy ||
            !dirty ||
            !validPrice ||
            !validStock ||
            !validDz ||
            !validHd ||
            !validMin ||
            !validName
          }
          style={{ padding: "9px 14px", fontSize: 12.5 }}
        >
          {busy ? "..." : saved ? "✓" : "Guardar"}
        </button>
        {!isCore && canPrice && (
          <button
            onClick={remove}
            className="btn"
            style={{
              marginLeft: "auto",
              padding: "9px 12px",
              fontSize: 12,
              background: "#fff",
              border: "1px solid rgb(var(--ink-rgb) / .25)",
              color: "rgb(var(--ink-rgb) / .7)",
            }}
          >
            Borrar
          </button>
        )}
      </div>

      {/* Lo que la tienda hace HOY con este producto, en una frase. El número
          de al lado decide una política de venta, y un número no se explica
          solo: "vacío" y "½" se leían igual y significan cosas distintas. */}
      <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 6, lineHeight: 1.45 }}>
        <IconLabel name="store" size={12}>
          {reglaDeVenta({ ...typed, minQty: minVal })}
        </IconLabel>
      </div>
    </div>
  );
}

function AddProductForm({
  onSave,
}: {
  onSave: (patch: Record<string, unknown>) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🥐");
  const [dollars, setDollars] = useState("");
  const [unit, setUnit] = useState<"dozen" | "unit">("dozen");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const validPrice = Number.isFinite(parseFloat(dollars)) && parseFloat(dollars) > 0;

  async function add() {
    if (!name.trim() || !validPrice) {
      setErr("Pon nombre y un precio válido.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const ok = await onSave({
        nameEs: name.trim(),
        emoji: emoji.trim() || "🥐",
        priceCents: Math.round(parseFloat(dollars) * 100),
        unit,
        active: true,
      });
      if (ok) {
        setName("");
        setDollars("");
        setEmoji("🥐");
        setOpen(false);
      } else setErr("No se pudo agregar.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="btn"
        style={{
          flex: "none",
          border: "2px dashed rgb(var(--ink-rgb) / .3)",
          background: "transparent",
          color: "var(--terracotta)",
          borderRadius: 14,
          padding: 14,
          fontSize: 13.5,
          fontWeight: 700,
        }}
      >
        + Agregar producto
      </button>
    );
  }

  return (
    <div
      className="card"
      style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}
    >
      <div style={{ fontWeight: 700, fontSize: 14 }}>Nuevo producto</div>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          className="field"
          value={emoji}
          onChange={(e) => setEmoji(e.target.value)}
          placeholder="🥐"
          style={{ maxWidth: 60, textAlign: "center" }}
        />
        <input
          className="field"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre (ej. Rellenas de crema)"
          style={{ flex: 1 }}
        />
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>$</span>
        <input
          className="field"
          inputMode="decimal"
          value={dollars}
          onChange={(e) => setDollars(e.target.value)}
          placeholder="25"
          style={{ maxWidth: 90 }}
        />
        <select
          className="field"
          value={unit}
          onChange={(e) => setUnit(e.target.value as "dozen" | "unit")}
          style={{ flex: 1 }}
        >
          <option value="dozen">por docena</option>
          <option value="unit">por unidad</option>
        </select>
      </div>
      {err && <div style={{ fontSize: 12, color: "var(--terracotta)" }}>{err}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button
          onClick={add}
          className="btn btn-terracotta"
          disabled={busy}
          style={{ flex: 1, padding: 12, fontSize: 13 }}
        >
          {busy ? "Agregando…" : "Agregar"}
        </button>
        <button
          onClick={() => setOpen(false)}
          className="btn"
          style={{
            padding: 12,
            fontSize: 13,
            background: "transparent",
            border: "1px solid rgb(var(--ink-rgb) / .25)",
            color: "rgb(var(--ink-rgb) / .7)",
          }}
        >
          Cancelar
        </button>
      </div>
      <div style={{ fontSize: 11, color: "var(--text-faint)" }}>
        Después de crearlo podrás subirle una foto tocando su imagen.
      </div>
    </div>
  );
}

"use client";

import type { Product } from "@/lib/types";
import { reglaDeVenta } from "@/lib/catalog";
import { fmtCents } from "@/lib/format";
import HelpTip from "@/components/ui/HelpTip";
import { IconLabel } from "@/components/ui/Icon";
import { PriceField } from "./PriceField";
import { useProductEditor } from "./useProductEditor";
import type { ProductActions } from "./types";

export function ProductRow({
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
  const {
    dollars,
    setDollars,
    active,
    setActive,
    stockStr,
    setStockStr,
    dzStr,
    setDzStr,
    hdStr,
    setHdStr,
    wsStr,
    setWsStr,
    wsDzStr,
    setWsDzStr,
    minStr,
    setMinStr,
    nameEs,
    setNameEs,
    nameEn,
    setNameEn,
    sub,
    busy,
    saved,
    imgBusy,
    imgErr,
    fileRef,
    validStock,
    validDz,
    minVal,
    validMin,
    hdVal,
    validHd,
    validWs,
    validWsDz,
    dirty,
    validPrice,
    validName,
    typed,
    preview,
    warnings,
    wsPreview,
    save,
    clearSub,
    onImage,
    remove,
  } = useProductEditor(product, actions);

  return (
    <div
      className="card"
      style={{ padding: "14px 16px", flex: "none", opacity: active ? 1 : 0.6 }}
    >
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
          <div style={{ fontWeight: 700, fontSize: 14 }}>
            {nameEs.trim() || product.nameEs}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
            Toca la foto para cambiarla
          </div>
        </div>
        <button
          onClick={() => setActive((a) => !a)}
          className="btn"
          style={{
            background: active
              ? "var(--terracotta)"
              : "rgb(var(--ink-rgb) / .12)",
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
        <div style={{ fontSize: 11, color: "var(--terracotta)", marginTop: 6 }}>
          {imgErr}
        </div>
      )}

      {/* What it's called. Editors change how the shop reads; only the owner
          changes what it costs — the price fields below are gated separately. */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 7,
          marginTop: 12,
        }}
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
        <div
          style={{
            marginTop: 14,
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
            Precios
          </div>

          <PriceField
            label={
              product.unit === "dozen"
                ? "Precio de la docena"
                : "Precio de una unidad"
            }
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
          <div
            style={{
              background: "var(--cream-alt)",
              borderRadius: 12,
              padding: "9px 12px",
            }}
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
              Así lo ve el cliente
            </div>
            <div
              style={{
                fontSize: 13.5,
                fontWeight: 700,
                color: "var(--terracotta)",
                marginTop: 3,
              }}
            >
              {preview || "—"}
            </div>
          </div>

          {/* Warn, never block: the owner may have a reason. */}
          {warnings.map((w) => (
            <div
              key={w}
              style={{
                fontSize: 12,
                color: "var(--terracotta)",
                lineHeight: 1.45,
              }}
            >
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
              <span
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                Precio mayorista
                <HelpTip
                  align="left"
                  text="Lo que paga un cliente al por mayor (un café, un negocio). No sale en la tienda: sólo se usa cuando marcas un pedido manual como “Mayorista”. Si lo dejas vacío, a los mayoristas se les cobra el precio de siempre por este producto."
                />
              </span>
            </div>

            <PriceField
              label={
                product.unit === "dozen"
                  ? "Mayorista · la docena"
                  : "Mayorista · una unidad"
              }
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
                help="Se aplica a cada grupo de 12. Las unidades sueltas usan el precio mayorista por unidad si está configurado o el normal si se dejó vacío."
                value={wsDzStr}
                onChange={setWsDzStr}
                valid={validWsDz}
                placeholder="—"
                optional
              />
            )}

            {wsPreview ? (
              <div
                style={{
                  background: "var(--cream-alt)",
                  borderRadius: 12,
                  padding: "9px 12px",
                }}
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
                    <div
                      style={{
                        fontSize: 11.5,
                        color: "var(--text-faint)",
                        marginTop: 3,
                      }}
                    >
                      La ½ docena mayorista sale a la mitad de la docena
                      mayorista.
                    </div>
                  )}
              </div>
            ) : (
              <div
                style={{
                  fontSize: 11.5,
                  color: "var(--text-faint)",
                  lineHeight: 1.45,
                }}
              >
                Sin precio mayorista: a un pedido mayorista se le cobra{" "}
                {fmtCents(typed.priceCents)} igual que a todos.
              </div>
            )}
          </div>
        </div>
      )}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          marginTop: 12,
          flexWrap: "wrap",
        }}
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
      <div
        style={{
          fontSize: 11.5,
          color: "var(--text-faint)",
          marginTop: 6,
          lineHeight: 1.45,
        }}
      >
        <IconLabel name="store" size={12}>
          {reglaDeVenta({ ...typed, minQty: minVal })}
        </IconLabel>
      </div>
    </div>
  );
}

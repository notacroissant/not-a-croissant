"use client";

import { useEffect, useRef, useState } from "react";
import {
  hasWholesalePrice,
  priceLabel,
  stockQty,
  wholesaleView,
} from "@/lib/catalog";
import { priceWarnings } from "@/lib/priceWarnings";
import { fmtQty, parseQty } from "@/lib/format";
import { uploadImage } from "@/lib/uploadImage";
import type { Product } from "@/lib/types";
import type { ProductActions } from "./types";

/** One editor owns the draft, preview, validation and persistence of a product. */
export function useProductEditor(product: Product, actions: ProductActions) {
  const [dollars, setDollars] = useState((product.priceCents / 100).toString());
  const [active, setActive] = useState(product.active);
  // Stock as text: "" = unlimited, "0" = sold out.
  const [stockStr, setStockStr] = useState(
    typeof product.stock === "number" ? String(product.stock) : "",
  );
  // Per-dozen price for unit products ("" = no dozen deal).
  const [dzStr, setDzStr] = useState(
    typeof product.dozenPriceCents === "number"
      ? (product.dozenPriceCents / 100).toString()
      : "",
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
    typeof product.minQty === "number" && product.minQty > 0
      ? fmtQty(product.minQty)
      : "",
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
      typeof product.dozenPriceCents === "number"
        ? (product.dozenPriceCents / 100).toString()
        : "",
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
    stockStr.trim() === ""
      ? null
      : Math.max(0, stockQty(product.unit, Number(stockStr)));
  const stockDirty =
    stockVal !== (typeof product.stock === "number" ? product.stock : null);
  const validStock =
    stockStr.trim() === "" ||
    (Number.isFinite(Number(stockStr)) && Number(stockStr) >= 0);
  const dzVal: number | null =
    dzStr.trim() === "" ? null : Math.round(parseFloat(dzStr) * 100);
  const dzDirty =
    dzVal !==
    (typeof product.dozenPriceCents === "number"
      ? product.dozenPriceCents
      : null);
  const validDz =
    dzStr.trim() === "" ||
    (Number.isFinite(parseFloat(dzStr)) && parseFloat(dzStr) > 0);
  // "½" is the whole point for a dozen product, so accept it as typed as well
  // as "0.5" or ",5" — the owner shouldn't have to know which one we parse.
  const minEmpty = minStr.trim() === "";
  const minNum = parseQty(minStr);
  const minVal: number | null = minEmpty ? null : Math.max(0, minNum);
  const validMin = minEmpty || (Number.isFinite(minNum) && minNum >= 0);
  const minDirty =
    minVal !==
    (typeof product.minQty === "number" && product.minQty > 0
      ? product.minQty
      : null);
  const hdVal: number | null =
    hdStr.trim() === "" ? null : Math.round(parseFloat(hdStr) * 100);
  const hdDirty =
    hdVal !==
    (typeof product.halfDozenPriceCents === "number"
      ? product.halfDozenPriceCents
      : null);
  const validHd =
    hdStr.trim() === "" ||
    (Number.isFinite(parseFloat(hdStr)) && parseFloat(hdStr) > 0);
  const wsVal: number | null =
    wsStr.trim() === "" ? null : Math.round(parseFloat(wsStr) * 100);
  const wsDirty =
    wsVal !==
    (typeof product.wholesalePriceCents === "number"
      ? product.wholesalePriceCents
      : null);
  const validWs =
    wsStr.trim() === "" ||
    (Number.isFinite(parseFloat(wsStr)) && parseFloat(wsStr) > 0);
  const wsDzVal: number | null =
    wsDzStr.trim() === "" ? null : Math.round(parseFloat(wsDzStr) * 100);
  const wsDzDirty =
    wsDzVal !==
    (typeof product.wholesaleDozenPriceCents === "number"
      ? product.wholesaleDozenPriceCents
      : null);
  const validWsDz =
    wsDzStr.trim() === "" ||
    (Number.isFinite(parseFloat(wsDzStr)) && parseFloat(wsDzStr) > 0);
  const textDirty =
    nameEs.trim() !== product.nameEs || nameEn.trim() !== product.nameEn;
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
  const validPrice =
    Number.isFinite(parseFloat(dollars)) && parseFloat(dollars) > 0;

  const validName = nameEs.trim() !== "";

  // What the shop would print if you saved right now — built with the very
  // same priceLabel() the shop calls, so the two can't drift apart.
  const typed: Product = {
    ...product,
    sub: "",
    priceCents: validPrice
      ? Math.round(parseFloat(dollars) * 100)
      : product.priceCents,
    halfDozenPriceCents: validHd
      ? hdVal
      : (product.halfDozenPriceCents ?? null),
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
  const wsPreview = hasWholesalePrice(typedWs)
    ? priceLabel(wholesaleView(typedWs))
    : "";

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
        (f.name.split(".").pop() || "jpg")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "") || "jpg";
      const url = await uploadImage(
        `product-images/${product.id}/photo.${ext}`,
        f,
      );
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

  return {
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
  };
}

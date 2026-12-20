"use client";
import { customerErrorMessage } from "@/lib/i18n/customerError";

import { useRef, useState } from "react";
import Link from "next/link";
import { isPickupDateValid, minPickupDate } from "@/lib/format";
import { MIN_LEAD_HOURS } from "@/lib/catalog";
import { usePickupDateLimit } from "./usePickupDateLimit";
import { useStoreConfig } from "./useStoreConfig";
import { bindText, type SiteTextData } from "@/lib/i18n/siteText";
import { IconLabel } from "@/components/ui/Icon";

const labelStyle: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  letterSpacing: ".08em",
  textTransform: "uppercase",
  marginBottom: 7,
  opacity: 0.8,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  background: "rgb(var(--cream-rgb) / .08)",
  border: "1px solid rgb(var(--cream-rgb) / .3)",
  borderRadius: 10,
  padding: "13px 14px",
  color: "var(--cream)",
  fontSize: 16,
  fontFamily: "inherit",
};

/** `menu` holds the choices, built from the live catalog by the landing. */
export default function PreorderForm({ text, menu, specialInquiry = false, inquiry }: { inquiry?: "cafe" | "event"; text: SiteTextData; menu: string[]; specialInquiry?: boolean }) {
  // Viene ya resuelto desde el servidor, con los textos que el obrador cambió
  // en el panel. El porqué de que sea dato y no traductor: lib/i18n/siteText.ts.
  const { t } = bindText(text);

  const { preordersOpen, loading: storeLoading, error: storeError } = useStoreConfig();
  const { minDate, now: dateNow, refresh: refreshDateLimit } = usePickupDateLimit();
  const PRODUCTS = menu;
  const es = text.locale === "es";
  const title = inquiry === "cafe" ? (es ? "Consulta para cafeterías" : "Café inquiry")
    : inquiry === "event" ? (es ? "Consulta para eventos" : "Event inquiry")
    : t(specialInquiry ? "ordering.specialTitle" : "preorder.formTitle");
  const notesHint = inquiry === "cafe"
    ? (es ? "Nombre del café, zona, formato y docenas por semana" : "Café name, neighborhood, format and dozens per week")
    : inquiry === "event"
    ? (es ? "Tipo de evento, zona y número de personas" : "Occasion, neighborhood and guest count")
    : t("ordering.specialNotesHint");
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    date: "",
    notes: "",
  });
  // One or more products (the "+ add another product" repeater).
  const sending = useRef(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [products, setProducts] = useState<string[]>([""]);
  const dateOk = !form.date || isPickupDateValid(form.date, dateNow);

  const upd = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (k === "date") { setErrorMessage(""); setState(current => current === "error" ? "idle" : current); }
  };

  const setProduct = (i: number, v: string) =>
    setProducts((ps) => ps.map((p, idx) => (idx === i ? v : p)));
  const addProduct = () => setProducts((ps) => [...ps, ""]);
  const removeProduct = (i: number) => setProducts((ps) => ps.filter((_, idx) => idx !== i));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    setErrorMessage("");
    const currentDate = refreshDateLimit();
    if (!isPickupDateValid(form.date, currentDate)) {
      setErrorMessage(t("ordering.dateLeadError", { date: minPickupDate(currentDate) }));
      setState("error");
      return;
    }
    const chosen = products.map((p) => p.trim()).filter(Boolean);
    if (chosen.length === 0) {
      setState("error");
      return;
    }
    const notes = inquiry ? [title, form.notes.trim()].filter(Boolean).join(" · ") : form.notes;
    sending.current = true;
    setState("loading");
    try {
      const res = await fetch("/api/preorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, notes, fulfillment, products: chosen, product: chosen.join(" · ") }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setErrorMessage(customerErrorMessage(data.error, text.locale, t("common.genericError")));
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    } finally {
      sending.current = false;
    }
  }

  if (state === "done") {
    return (
      <div
        style={{
          background: "var(--ink)",
          color: "var(--cream)",
          borderRadius: 24,
          padding: 44,
          textAlign: "center",
        }}
      >
        <div className="display" style={{ fontSize: 26 }}>
          {t("preorder.doneTitle")}
        </div>
        <p style={{ margin: "14px 0 20px", color: "rgb(var(--cream-rgb) / .8)", lineHeight: 1.6 }}>
          {t(specialInquiry ? "ordering.specialDone" : "preorder.doneBody")}
        </p>
        <Link
          href="/#hero"
          className="btn"
          style={{ background: "var(--terracotta)", color: "var(--cream)", padding: "14px 28px", display: "inline-block" }}
        >
          {t("preorder.doneCta")}
        </Link>
      </div>
    );
  }

  if (storeLoading || storeError) {
    return <div role="status" style={{ background: "var(--ink)", color: "var(--cream)", borderRadius: 24, padding: 44, textAlign: "center" }}>
      <p>{t(storeError ? "ordering.unavailable" : "ordering.loading")}</p>
      {storeError && <button type="button" className="btn" onClick={() => window.location.reload()}>{text.locale === "en" ? "Try again" : "Volver a intentar"}</button>}
    </div>;
  }

  if (!preordersOpen) {
    return (
      <div style={{ background: "var(--ink)", color: "var(--cream)", borderRadius: 24, padding: 44, textAlign: "center" }}>
        <div className="display" style={{ fontSize: 24 }}>{t("preorder.closedTitle")}</div>
        <p style={{ margin: "14px 0 20px", color: "rgb(var(--cream-rgb) / .8)", lineHeight: 1.6 }}>
          {t("preorder.closedBody")}
        </p>
        <Link href="/#faq" className="btn" style={{ background: "var(--terracotta)", color: "var(--cream)", padding: "14px 28px", display: "inline-block" }}>
          {t("preorder.closedCta")}
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      style={{ background: "var(--ink)", color: "var(--cream)", borderRadius: 24, padding: "clamp(16px, 5vw, 44px)" }}
    >
      <h3 className="display" style={{ margin: 0, fontSize: 24 }}>
        {title}
      </h3>
      <p style={{ margin: "10px 0 28px", fontSize: 14, lineHeight: 1.5, color: "rgb(var(--cream-rgb) / .75)" }}>
        {inquiry === "cafe" ? (es ? "Cotizamos el suministro mayorista por separado. Indica una fecha de inicio aproximada." : "We quote wholesale orders separately. Choose an approximate start date.")
          : inquiry === "event" ? (es ? "Cuéntanos qué planeas y para cuántas personas. Te confirmaremos la disponibilidad." : "Tell us your plans and guest count. We’ll check availability.")
          : t(specialInquiry ? "ordering.specialBody" : "preorder.formIntro")}
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 16 }}>
          <div>
            <div style={labelStyle}>{t("preorder.name")}</div>
            <input required aria-label={t("preorder.name")} autoComplete="name" maxLength={120} style={inputStyle} value={form.name} onChange={upd("name")} />
          </div>
          <div>
            <div style={labelStyle}>{t("preorder.email")}</div>
            <input required type="email" aria-label={t("preorder.email")} autoComplete="email" maxLength={200} style={inputStyle} value={form.email} onChange={upd("email")} />
          </div>
        </div>
        <div>
          <div style={labelStyle}>{t("preorder.phone")}</div>
          <input type="tel" aria-label={t("preorder.phone")} autoComplete="tel" maxLength={40} style={inputStyle} value={form.phone} onChange={upd("phone")} />
        </div>
        <div>
          <div style={labelStyle}>{t("preorder.products")}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {products.map((p, i) => (
              <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <select
                  required
                  aria-label={t("preorder.products")}
                  style={{ ...inputStyle, flex: 1, minWidth: 0 }}
                  value={p}
                  onChange={(e) => setProduct(i, e.target.value)}
                >
                  <option value="">{t("preorder.selectProduct")}</option>
                  {PRODUCTS.map((opt) => (
                    <option key={opt}>{opt}</option>
                  ))}
                </select>
                {products.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeProduct(i)}
                    aria-label={t("preorder.removeProduct")}
                    style={{
                      flex: "none",
                      width: 40,
                      height: 44,
                      borderRadius: 10,
                      border: "1px solid rgb(var(--cream-rgb) / .3)",
                      background: "transparent",
                      color: "var(--cream)",
                      cursor: "pointer",
                      fontSize: 18,
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={addProduct}
            style={{
              marginTop: 10,
              background: "transparent",
              border: "1px dashed rgb(var(--cream-rgb) / .4)",
              color: "var(--gold)",
              borderRadius: 10,
              padding: "10px 14px",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              width: "100%",
            }}
          >
            {t("preorder.addProduct")}
          </button>
        </div>
        {/* minWidth 0 on both columns: a grid item won't shrink past its own
            content, and "🚗 Delivery" was wide enough to push the whole page
            into horizontal scroll on a 360px phone. */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 16 }}>
          <div style={{ minWidth: 0 }}>
            <div style={labelStyle}>{t(specialInquiry ? "ordering.specialDate" : "preorder.date")}</div>
            <input required type="date" aria-label={t(specialInquiry ? "ordering.specialDate" : "preorder.date")} min={minDate} aria-invalid={!dateOk} style={{ ...inputStyle, maxWidth: "100%" }} value={form.date} onChange={upd("date")} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={labelStyle}>{t("preorder.fulfillment")}</div>
            <div style={{ display: "flex", gap: 8 }}>
              {(["pickup", "delivery"] as const).map((f) => {
                const active = fulfillment === f;
                return (
                  <button
                    type="button"
                    aria-pressed={active}
                    key={f}
                    onClick={() => setFulfillment(f)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      textAlign: "center",
                      cursor: "pointer",
                      borderRadius: 10,
                      padding: "13px 8px",
                      fontSize: 13,
                      fontWeight: active ? 700 : 600,
                      background: active ? "var(--gold)" : "transparent",
                      color: active ? "var(--maroon)" : "var(--cream)",
                      border: active ? "none" : "1px solid rgb(var(--cream-rgb) / .3)",
                    }}
                  >
                    <IconLabel name={f === "pickup" ? "pin" : "truck"} size={13}>{f === "pickup" ? t("preorder.pickup") : t("preorder.delivery")}</IconLabel>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        {!dateOk && <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--gold)" }}>{t("ordering.dateLeadError", { date: minDate })}</p>}
        <div>
          <div style={labelStyle}>{inquiry ? notesHint : t(specialInquiry ? "ordering.specialNotes" : "preorder.notes")}</div>
          <textarea aria-label={inquiry ? notesHint : t(specialInquiry ? "ordering.specialNotes" : "preorder.notes")} maxLength={specialInquiry ? 960 : 1000} placeholder={specialInquiry ? notesHint : undefined} rows={3} style={{ ...inputStyle, resize: "vertical" }} value={form.notes} onChange={upd("notes")} />
        </div>
        <div style={{ fontSize: 12.5, color: "var(--gold)" }}>
          <IconLabel name="alert" size={12}>{t("ordering.availableDatesNotice", { hours: MIN_LEAD_HOURS })}</IconLabel>
          {specialInquiry && <p style={{ margin: "8px 0 0" }}>{t("ordering.specialLead")}</p>}
        </div>
        <button
          type="submit"
          className="btn"
          disabled={state === "loading" || !dateOk}
          style={{ background: "var(--terracotta)", color: "var(--cream)", padding: 17, fontSize: 15, letterSpacing: ".04em" }}
        >
          {state === "loading" ? t("preorder.sending") : t(specialInquiry ? "ordering.specialSubmit" : "preorder.submit")}
        </button>
        {state === "error" && (
          <div role="alert" style={{ fontSize: 13, color: "var(--gold)" }}>{errorMessage || t("common.genericError")}</div>
        )}
      </div>
    </form>
  );
}

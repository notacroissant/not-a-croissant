"use client";

import { useState } from "react";
import Link from "next/link";
import { usePreordersOpen } from "./usePreordersOpen";

const PRODUCTS = [
  "🥐 Clásicas — fresh — $25/dozen",
  "❄️ Clásicas — frozen — $20/dozen",
  "🍫 Rellenas dulce de leche — $4/unit · $42/dozen",
  "🧀 Rellenas jamón & queso — $4/unit · $42/dozen",
];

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
  background: "rgba(246,239,228,.08)",
  border: "1px solid rgba(246,239,228,.3)",
  borderRadius: 10,
  padding: "13px 14px",
  color: "var(--cream)",
  fontSize: 14,
  fontFamily: "inherit",
};

export default function PreorderForm() {
  const preordersOpen = usePreordersOpen();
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
  const [products, setProducts] = useState<string[]>([""]);

  const upd = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const setProduct = (i: number, v: string) =>
    setProducts((ps) => ps.map((p, idx) => (idx === i ? v : p)));
  const addProduct = () => setProducts((ps) => [...ps, ""]);
  const removeProduct = (i: number) => setProducts((ps) => ps.filter((_, idx) => idx !== i));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const chosen = products.map((p) => p.trim()).filter(Boolean);
    if (chosen.length === 0) {
      setState("error");
      return;
    }
    setState("loading");
    try {
      const res = await fetch("/api/preorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, fulfillment, products: chosen, product: chosen.join(" · ") }),
      });
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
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
          ¡Recibido!
        </div>
        <p style={{ margin: "14px 0 20px", color: "rgba(246,239,228,.8)", lineHeight: 1.6 }}>
          We&apos;ll confirm your pre-order personally within a few hours.
          <br />
          <span className="serif-italic">Te confirmamos en pocas horas.</span>
        </p>
        <Link
          href="/app"
          className="btn"
          style={{ background: "var(--gold)", color: "var(--maroon)", padding: "14px 28px", display: "inline-block" }}
        >
          Or order online now →
        </Link>
      </div>
    );
  }

  if (!preordersOpen) {
    return (
      <div style={{ background: "var(--ink)", color: "var(--cream)", borderRadius: 24, padding: 44, textAlign: "center" }}>
        <div className="display" style={{ fontSize: 24 }}>Pre-órdenes cerradas</div>
        <p style={{ margin: "14px 0 20px", color: "rgba(246,239,228,.8)", lineHeight: 1.6 }}>
          Por ahora no tomamos pre-órdenes. Suscribite y te avisamos cuando reabramos.
          <br />
          <span className="serif-italic">We&apos;re paused — subscribe to hear first.</span>
        </p>
        <Link href="/#faq" className="btn" style={{ background: "var(--gold)", color: "var(--maroon)", padding: "14px 28px", display: "inline-block" }}>
          Ver la carta
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      style={{ background: "var(--ink)", color: "var(--cream)", borderRadius: 24, padding: 44 }}
    >
      <h3 className="display" style={{ margin: 0, fontSize: 24 }}>
        Pre-order / Pre-pedido
      </h3>
      <p style={{ margin: "10px 0 28px", fontSize: 14, lineHeight: 1.5, color: "rgba(246,239,228,.75)" }}>
        We&apos;ll confirm everything personally. No bots.{" "}
        <span className="serif-italic">Te confirmamos todo en persona. Sin robots.</span>
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div>
            <div style={labelStyle}>Name / Nombre</div>
            <input required style={inputStyle} value={form.name} onChange={upd("name")} />
          </div>
          <div>
            <div style={labelStyle}>Email</div>
            <input required type="email" style={inputStyle} value={form.email} onChange={upd("email")} />
          </div>
        </div>
        <div>
          <div style={labelStyle}>Phone / Teléfono</div>
          <input type="tel" style={inputStyle} value={form.phone} onChange={upd("phone")} />
        </div>
        <div>
          <div style={labelStyle}>Products / Productos</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {products.map((p, i) => (
              <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <select
                  required
                  style={{ ...inputStyle, flex: 1 }}
                  value={p}
                  onChange={(e) => setProduct(i, e.target.value)}
                >
                  <option value="">Select / Elegí un producto...</option>
                  {PRODUCTS.map((opt) => (
                    <option key={opt}>{opt}</option>
                  ))}
                </select>
                {products.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeProduct(i)}
                    aria-label="Quitar producto"
                    style={{
                      flex: "none",
                      width: 40,
                      height: 44,
                      borderRadius: 10,
                      border: "1px solid rgba(246,239,228,.3)",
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
              border: "1px dashed rgba(246,239,228,.4)",
              color: "var(--gold)",
              borderRadius: 10,
              padding: "10px 14px",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              width: "100%",
            }}
          >
            + Add another product / Añadir otro
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div>
            <div style={labelStyle}>Preferred date / Fecha</div>
            <input required type="date" style={inputStyle} value={form.date} onChange={upd("date")} />
          </div>
          <div>
            <div style={labelStyle}>Fulfillment / Entrega</div>
            <div style={{ display: "flex", gap: 8 }}>
              {(["pickup", "delivery"] as const).map((f) => {
                const active = fulfillment === f;
                return (
                  <span
                    key={f}
                    onClick={() => setFulfillment(f)}
                    style={{
                      flex: 1,
                      textAlign: "center",
                      cursor: "pointer",
                      borderRadius: 10,
                      padding: "13px 8px",
                      fontSize: 13,
                      fontWeight: active ? 700 : 600,
                      background: active ? "var(--gold)" : "transparent",
                      color: active ? "var(--maroon)" : "var(--cream)",
                      border: active ? "none" : "1px solid rgba(246,239,228,.3)",
                    }}
                  >
                    {f === "pickup" ? "📍 Pickup NYC" : "🚗 Delivery"}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
        <div>
          <div style={labelStyle}>Notes / Notas (optional)</div>
          <textarea rows={3} style={{ ...inputStyle, resize: "vertical" }} value={form.notes} onChange={upd("notes")} />
        </div>
        <div style={{ fontSize: 12.5, color: "var(--gold)" }}>
          ⚠ We need at least 24 hours. / Necesitamos al menos 24 horas.
        </div>
        <button
          type="submit"
          className="btn"
          disabled={state === "loading"}
          style={{ background: "var(--gold)", color: "var(--maroon)", padding: 17, fontSize: 15, letterSpacing: ".04em" }}
        >
          {state === "loading" ? "Enviando..." : "Place pre-order / Hacer pedido →"}
        </button>
        {state === "error" && (
          <div style={{ fontSize: 13, color: "var(--gold)" }}>Algo salió mal. Probá de nuevo.</div>
        )}
      </div>
    </form>
  );
}

"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { fmtCents, isPickupDateValid, minPickupDate } from "@/lib/format";
import type { PaymentMethod } from "@/lib/types";
import StripePayment from "@/components/portal/StripePayment";

type Payment = "apple" | "card" | "venmo";

export default function CheckoutPage() {
  const router = useRouter();
  const { lines, totalCents, hasItems, clear } = useCart();
  const { getToken } = useAuth();

  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [pickupDate, setPickupDate] = useState<string>(() => minPickupDate());
  const [payment, setPayment] = useState<Payment>("apple");
  const [notes] = useState<string>("");

  // Delivery details
  const [addr, setAddr] = useState({ line1: "", line2: "", city: "New York", zip: "", instructions: "" });
  const [phone, setPhone] = useState("");
  const updAddr = (k: keyof typeof addr) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setAddr((a) => ({ ...a, [k]: e.target.value }));

  const [phase, setPhase] = useState<"form" | "pay">("form");
  const [order, setOrder] = useState<{ orderId: string; clientSecret: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const minDate = useMemo(() => minPickupDate(), []);
  const dateOk = fulfillment === "delivery" || isPickupDateValid(pickupDate);
  const addressOk =
    fulfillment === "pickup" ||
    (addr.line1.trim() !== "" && addr.city.trim() !== "" && addr.zip.trim() !== "" && phone.trim() !== "");
  const canSubmit = dateOk && addressOk;
  const isOnline = payment === "apple" || payment === "card";

  if (!hasItems && phase === "form") {
    return (
      <EmptyCheckout onShop={() => router.push("/app")} />
    );
  }

  async function placeOrder() {
    setBusy(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) {
        router.replace("/login?next=/app/checkout");
        return;
      }
      const method: PaymentMethod = payment; // 'apple' | 'card' | 'venmo'
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          items: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
          fulfillment,
          pickupDate: fulfillment === "pickup" ? pickupDate : null,
          address: fulfillment === "delivery" ? addr : null,
          customerPhone: fulfillment === "delivery" ? phone : null,
          paymentMethod: method,
          notes: notes || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo crear el pedido");

      if (data.requiresPayment && data.clientSecret) {
        setOrder({ orderId: data.orderId, clientSecret: data.clientSecret });
        setPhase("pay");
      } else {
        // Venmo / Zelle — offline. Order created as pending.
        clear();
        router.push(`/app/confirm?order=${data.orderId}`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const returnUrl =
    (typeof window !== "undefined" ? window.location.origin : "") +
    `/app/confirm?order=${order?.orderId ?? ""}`;

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 20px 6px" }}>
        <button
          onClick={() => (phase === "pay" ? setPhase("form") : router.push("/app"))}
          className="btn"
          style={{
            width: 36,
            height: 36,
            border: "1px solid rgba(59,10,10,.25)",
            background: "transparent",
            borderRadius: "50%",
            fontSize: 16,
          }}
          aria-label="Volver"
        >
          ←
        </button>
        <div className="display" style={{ fontSize: 20 }}>
          {phase === "pay" ? "Pago" : "Checkout"}
        </div>
      </div>

      <div style={{ padding: "6px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        {/* Order summary */}
        <div className="card" style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 9, flex: "none" }}>
          {lines.map((l) => (
            <div key={l.productId} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
              <span>
                {l.emoji} {l.name} × {l.qty}
                {l.unit === "dozen" ? " doz" : ""}
              </span>
              <span style={{ fontWeight: 700 }}>{fmtCents(l.lineTotalCents)}</span>
            </div>
          ))}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 15,
              fontWeight: 700,
              borderTop: "1px dashed rgba(59,10,10,.25)",
              paddingTop: 9,
            }}
          >
            <span>Total</span>
            <span style={{ color: "var(--terracotta)" }}>{fmtCents(totalCents)}</span>
          </div>
        </div>

        {phase === "form" ? (
          <>
            {/* Fulfillment */}
            <div style={{ display: "flex", gap: 10, flex: "none" }}>
              <FulfillmentButton
                active={fulfillment === "pickup"}
                onClick={() => setFulfillment("pickup")}
                title="📍 Pickup NYC"
                sub="Retiro en el obrador"
              />
              <FulfillmentButton
                active={fulfillment === "delivery"}
                onClick={() => setFulfillment("delivery")}
                title="🚗 Delivery"
                sub="A coordinar"
              />
            </div>

            {fulfillment === "pickup" && (
              <div style={{ flex: "none" }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", marginBottom: 6 }}>
                  Fecha de pickup
                </div>
                <input
                  type="date"
                  className="field"
                  value={pickupDate}
                  min={minDate}
                  onChange={(e) => setPickupDate(e.target.value)}
                />
                {!dateOk && (
                  <div style={{ fontSize: 11.5, color: "var(--terracotta)", marginTop: 6 }}>
                    ⚠ Necesitamos al menos 72 horas de anticipación.
                  </div>
                )}
              </div>
            )}

            {fulfillment === "delivery" && (
              <div style={{ flex: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)" }}>
                  Dirección de entrega
                </div>
                <input className="field" placeholder="Calle y número" value={addr.line1} onChange={updAddr("line1")} />
                <input className="field" placeholder="Depto / piso / timbre (opcional)" value={addr.line2} onChange={updAddr("line2")} />
                <div style={{ display: "flex", gap: 8 }}>
                  <input className="field" style={{ flex: 2 }} placeholder="Ciudad" value={addr.city} onChange={updAddr("city")} />
                  <input className="field" style={{ flex: 1 }} placeholder="ZIP" value={addr.zip} onChange={updAddr("zip")} inputMode="numeric" />
                </div>
                <input className="field" type="tel" placeholder="Teléfono de contacto" value={phone} onChange={(e) => setPhone(e.target.value)} />
                <input className="field" placeholder="Instrucciones para el repartidor (opcional)" value={addr.instructions} onChange={updAddr("instructions")} />
                {!addressOk && (
                  <div style={{ fontSize: 11.5, color: "var(--terracotta)" }}>
                    Completá calle, ciudad, ZIP y teléfono para el delivery.
                  </div>
                )}
              </div>
            )}

            {/* Payment method */}
            <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", flex: "none" }}>
              Pago
            </div>
            <button
              onClick={() => setPayment("apple")}
              className="btn"
              style={{ background: "#000", color: "#fff", padding: 14, fontSize: 15, fontWeight: 600, border: `2px solid ${payment === "apple" ? "var(--terracotta)" : "transparent"}`, flex: "none" }}
            >
               Pay / Google Pay
            </button>
            <PaymentRow active={payment === "card"} onClick={() => setPayment("card")} icon="💳" label="Tarjeta" hint="Stripe" />
            <PaymentRow active={payment === "venmo"} onClick={() => setPayment("venmo")} icon="💬" label="Venmo / Zelle" hint="coordinamos por DM" />

            {error && <div style={{ fontSize: 13, color: "var(--terracotta)", flex: "none" }}>{error}</div>}

            <div style={{ marginTop: "auto", paddingTop: 6, flex: "none" }}>
              <button
                onClick={placeOrder}
                className="btn btn-terracotta"
                disabled={busy || !canSubmit}
                style={{ width: "100%", padding: 16, fontSize: 15 }}
              >
                {busy
                  ? "..."
                  : payment === "venmo"
                  ? "Enviar pedido — pago por DM"
                  : `Pagar ${fmtCents(totalCents)}`}
              </button>
              <div style={{ textAlign: "center", fontSize: 11, color: "rgba(59,10,10,.55)", marginTop: 7 }}>
                ⚠ Necesitamos al menos 72 horas
              </div>
            </div>
          </>
        ) : (
          order && (
            <div style={{ flex: "none", marginTop: 4 }}>
              <StripePayment
                clientSecret={order.clientSecret}
                totalCents={totalCents}
                returnUrl={returnUrl}
                onSuccess={() => {
                  clear();
                  router.push(`/app/confirm?order=${order.orderId}`);
                }}
              />
            </div>
          )
        )}
      </div>
    </>
  );
}

function EmptyCheckout({ onShop }: { onShop: () => void }) {
  return (
    <div style={{ flex: 1, display: "grid", placeItems: "center", padding: 32, textAlign: "center" }}>
      <div>
        <div style={{ fontSize: 40 }}>🛍️</div>
        <p style={{ color: "rgba(59,10,10,.6)", fontSize: 14 }}>Tu carrito está vacío.</p>
        <button onClick={onShop} className="btn btn-primary" style={{ padding: "12px 24px", fontSize: 14 }}>
          Ir a la tienda
        </button>
      </div>
    </div>
  );
}

function FulfillmentButton({ active, onClick, title, sub }: { active: boolean; onClick: () => void; title: string; sub: string }) {
  return (
    <button
      onClick={onClick}
      className="btn"
      style={{
        flex: 1,
        borderRadius: 14,
        padding: 13,
        textAlign: "center",
        fontSize: 12.5,
        fontWeight: 700,
        background: active ? "var(--ink)" : "#fff",
        color: active ? "var(--cream)" : "rgba(59,10,10,.7)",
        border: "1px solid rgba(59,10,10,.25)",
      }}
    >
      {title}
      <div style={{ fontWeight: 400, fontSize: 10.5, opacity: 0.75, marginTop: 2 }}>{sub}</div>
    </button>
  );
}

function PaymentRow({ active, onClick, icon, label, hint }: { active: boolean; onClick: () => void; icon: string; label: string; hint: string }) {
  return (
    <button
      onClick={onClick}
      className="btn"
      style={{
        background: "#fff",
        border: `2px solid ${active ? "var(--terracotta)" : "rgba(59,10,10,.15)"}`,
        borderRadius: 14,
        padding: "13px 16px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        fontSize: 13.5,
        flex: "none",
      }}
    >
      <span>{icon}</span>
      <span style={{ flex: 1, fontWeight: 600, textAlign: "left" }}>{label}</span>
      <span style={{ fontSize: 11.5, color: "rgba(59,10,10,.5)" }}>{hint}</span>
    </button>
  );
}

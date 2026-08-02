"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import { fmtCents, isPickupDateValid, minPickupDate } from "@/lib/format";
import { useStoreConfig } from "@/components/useStoreConfig";
import type { CouponType, DeliveryAddress, Order, PaymentMethod } from "@/lib/types";
import { discountFor } from "@/lib/coupon";
import DeliveryFields, { EMPTY_ADDR, type AddrState } from "@/components/portal/DeliveryFields";
import { useZelleUpload } from "@/components/portal/useZelleUpload";
import { mapsEnabled } from "@/lib/maps";
import Icon from "@/components/ui/Icon";
import SectionLabel from "@/components/ui/SectionLabel";
import { AppleGlyph } from "@/components/ui/BrandGlyphs";

/** Map a stored delivery address to the editable checkout field state. */
function addrFromDelivery(a: DeliveryAddress): AddrState {
  return {
    line1: a.line1 || "",
    line2: a.line2 || "",
    city: a.city || "New York",
    zip: a.zip || "",
    instructions: a.instructions || "",
    lat: a.lat ?? null,
    lng: a.lng ?? null,
  };
}

// Stripe SDK (~heavy) loads only when the customer reaches the card step.
const StripePayment = dynamic(() => import("@/components/portal/StripePayment"), {
  ssr: false,
  loading: () => <div className="skeleton" style={{ height: 180, borderRadius: 14 }} />,
});

type Payment = "apple" | "card" | "zelle";

export default function CheckoutPage() {
  const router = useRouter();
  const { lines, totalCents, hasItems, clear } = useCart();
  const { getToken, user, profile } = useAuth();
  const store = useStoreConfig();

  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [pickupDate, setPickupDate] = useState<string>(() => minPickupDate());
  const [payment, setPayment] = useState<Payment>("apple");
  const [notes] = useState<string>("");

  // Delivery details
  const [addr, setAddr] = useState<AddrState>(EMPTY_ADDR);
  const [phone, setPhone] = useState("");
  const [saveAddr, setSaveAddr] = useState(true);

  // Discount coupon
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; type: CouponType; value: number } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState("");

  // Pre-fill address/phone once: saved profile address first, else the most
  // recent delivery order. Runs when the profile resolves; never overwrites edits.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !user || !profile) return;
    seeded.current = true;
    if (profile.address?.line1) {
      setAddr(addrFromDelivery(profile.address));
      if (profile.phone) setPhone((p) => p || profile.phone || "");
      return;
    }
    if (profile.phone) setPhone((p) => p || profile.phone || "");
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, "orders"), where("userId", "==", user.uid)));
        const deliveries: Order[] = [];
        snap.forEach((d) => {
          const o = { id: d.id, ...(d.data() as Omit<Order, "id">) };
          if (o.fulfillment === "delivery" && o.address?.line1) deliveries.push(o);
        });
        const latest = deliveries.sort((a, b) => b.createdAt - a.createdAt)[0];
        if (latest?.address) {
          setAddr(addrFromDelivery(latest.address));
          if (latest.customerPhone) setPhone((p) => p || latest.customerPhone || "");
        }
      } catch {
        // best-effort prefill; ignore
      }
    })();
  }, [user, profile]);

  const [phase, setPhase] = useState<"form" | "pay" | "zelle">("form");
  const [order, setOrder] = useState<{ orderId: string; orderNum: string; clientSecret: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const minDate = useMemo(() => minPickupDate(), []);
  const dateOk = isPickupDateValid(pickupDate); // preferred date applies to both now
  const phoneOk = phone.trim() !== ""; // needed to coordinate the final date
  const fieldsOk =
    addr.line1.trim() !== "" && addr.city.trim() !== "" && addr.zip.trim() !== "" && phoneOk;
  // When Maps is on, also require a confirmed location so the pin can't land on Null Island.
  const addressOk =
    fulfillment === "pickup" || (fieldsOk && (!mapsEnabled() || (addr.lat != null && addr.lng != null)));
  const storeClosed = !store.preordersOpen;
  const canSubmit = dateOk && addressOk && phoneOk && !storeClosed;
  const isOnline = payment === "apple" || payment === "card";
  const deliveryFee = fulfillment === "delivery" ? store.deliveryFeeCents : 0;
  const discountCents = coupon
    ? discountFor({ type: coupon.type, value: coupon.value } as import("@/lib/types").Coupon, totalCents, deliveryFee)
    : 0;
  const grandTotal = Math.max(0, totalCents + deliveryFee - discountCents);

  async function applyCoupon() {
    const code = couponInput.trim();
    if (!code) return;
    setCouponBusy(true);
    setCouponError("");
    try {
      const res = await fetch(
        `/api/coupons/validate?code=${encodeURIComponent(code)}&itemsCents=${totalCents}&feeCents=${deliveryFee}`
      );
      const data = await res.json();
      if (!data.valid) {
        setCoupon(null);
        setCouponError(data.reason || "Cupón inválido.");
        return;
      }
      setCoupon({ code: data.code, type: data.type as CouponType, value: Number(data.value) || 0 });
    } catch {
      setCouponError("No se pudo validar el cupón.");
    } finally {
      setCouponBusy(false);
    }
  }

  function removeCoupon() {
    setCoupon(null);
    setCouponInput("");
    setCouponError("");
  }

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
      // Delivery reserves without paying (pay after we confirm the date).
      const method: PaymentMethod = fulfillment === "delivery" ? "card" : payment;
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          items: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
          fulfillment,
          pickupDate: pickupDate || null, // preferred date (to be coordinated)
          address: fulfillment === "delivery" ? addr : null,
          customerPhone: phone || null,
          paymentMethod: method,
          notes: notes || null,
          couponCode: coupon?.code || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error([data.error, data.detail].filter(Boolean).join(" · ") || "No se pudo crear el pedido");

      // Save this address/phone to the profile so next time it pre-fills.
      if (fulfillment === "delivery" && saveAddr && user) {
        const address: DeliveryAddress = {
          line1: addr.line1.trim(),
          line2: addr.line2.trim() || null,
          city: addr.city.trim() || "New York",
          zip: addr.zip.trim(),
          instructions: addr.instructions.trim() || null,
          lat: addr.lat,
          lng: addr.lng,
        };
        void updateDoc(doc(db, "users", user.uid), { address, phone: phone.trim() || null }).catch(() => {});
      }

      if (data.requiresPayment && data.clientSecret) {
        // Pickup, card/wallet → pay now.
        setOrder({ orderId: data.orderId, orderNum: data.orderNum, clientSecret: data.clientSecret });
        setPhase("pay");
      } else if (fulfillment === "pickup" && payment === "zelle") {
        // Pickup, Zelle → upload the receipt now.
        setOrder({ orderId: data.orderId, orderNum: data.orderNum, clientSecret: null });
        setPhase("zelle");
      } else {
        // Delivery → reserved; pay later once we confirm the date.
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
          onClick={() =>
            phase === "pay"
              ? setPhase("form")
              : phase === "zelle"
              ? router.push(`/app/confirm?order=${order?.orderId ?? ""}`)
              : router.push("/app")
          }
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
          {phase === "pay" ? "Pago" : phase === "zelle" ? "Pago con Zelle" : "Checkout"}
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
          <div style={{ borderTop: "1px dashed rgba(59,10,10,.25)", paddingTop: 9, display: "flex", flexDirection: "column", gap: 6 }}>
            {(deliveryFee > 0 || discountCents > 0) && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "rgba(59,10,10,.7)" }}>
                <span>Subtotal</span>
                <span>{fmtCents(totalCents)}</span>
              </div>
            )}
            {deliveryFee > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "rgba(59,10,10,.7)" }}>
                <span>🚗 Envío</span>
                <span style={{ fontWeight: 700, color: "var(--ink)" }}>{fmtCents(deliveryFee)}</span>
              </div>
            )}
            {discountCents > 0 && coupon && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--terracotta)" }}>
                <span>🏷️ {coupon.code}</span>
                <span style={{ fontWeight: 700 }}>−{fmtCents(discountCents)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15, fontWeight: 700 }}>
              <span>Total</span>
              <span style={{ color: "var(--terracotta)" }}>{fmtCents(grandTotal)}</span>
            </div>
          </div>
          {fulfillment === "delivery" && (
            <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--terracotta)", display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
              🔒 No se cobra ahora · pagás después de confirmar la fecha
            </div>
          )}
        </div>

        {phase === "form" ? (
          <>
            {storeClosed && (
              <div
                className="card"
                style={{ padding: "14px 16px", background: "var(--amber-bg, #fdf1d6)", border: "1px solid rgba(180,120,20,.3)", fontSize: 13, lineHeight: 1.5, color: "var(--ink)", flex: "none" }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>😴 Tienda cerrada</div>
                {store.closedMessage}
              </div>
            )}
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

            {/* Preferred date — applies to pickup and delivery; the final date is coordinated by hand */}
            <div style={{ flex: "none" }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", marginBottom: 6 }}>
                Fecha preferida
              </div>
              <input
                type="date"
                className="field"
                value={pickupDate}
                min={minDate}
                onChange={(e) => setPickupDate(e.target.value)}
              />
              <div style={{ fontSize: 11.5, color: "rgba(59,10,10,.6)", marginTop: 6 }}>
                Es tentativa — te confirmamos la fecha final por WhatsApp/DM.
              </div>
              {!dateOk && (
                <div style={{ fontSize: 11.5, color: "var(--terracotta)", marginTop: 4 }}>
                  ⚠ Necesitamos al menos 24 horas de anticipación.
                </div>
              )}
            </div>

            {fulfillment === "delivery" && (
              <>
                <DeliveryFields addr={addr} setAddr={setAddr} phone={phone} setPhone={setPhone} showError={!addressOk} />
                <label style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 12.5, color: "rgba(59,10,10,.7)", flex: "none", cursor: "pointer" }}>
                  <input type="checkbox" checked={saveAddr} onChange={(e) => setSaveAddr(e.target.checked)} style={{ width: 16, height: 16, accentColor: "var(--terracotta)" }} />
                  Guardar esta dirección en mi cuenta
                </label>
              </>
            )}

            {fulfillment === "pickup" && (
              <div style={{ flex: "none" }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", marginBottom: 6 }}>
                  Teléfono / WhatsApp
                </div>
                <input
                  type="tel"
                  className="field"
                  placeholder="+1 555 123 4567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <div style={{ fontSize: 11.5, color: "rgba(59,10,10,.6)", marginTop: 6 }}>
                  Para coordinar la fecha y avisarte cuando esté listo.
                </div>
                {store.pickupPoints.length > 0 && (
                  <div style={{ fontSize: 11.5, color: "rgba(59,10,10,.7)", marginTop: 8, background: "var(--cream-alt)", borderRadius: 10, padding: "8px 10px" }}>
                    📍 Puntos de retiro: {store.pickupPoints.join(" · ")}
                  </div>
                )}
              </div>
            )}

            {/* Payment — pickup pays now; delivery reserves and pays after we confirm the date */}
            {fulfillment === "pickup" ? (
              <>
                <SectionLabel style={{ flex: "none" }}>Pago</SectionLabel>
                <button
                  onClick={() => setPayment("apple")}
                  className="btn"
                  style={{ background: "#000", color: "#fff", padding: 14, fontSize: 15, fontWeight: 600, border: `2px solid ${payment === "apple" ? "var(--terracotta)" : "transparent"}`, flex: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                >
                  <AppleGlyph /> Pay / Google Pay
                </button>
                <PaymentRow active={payment === "card"} onClick={() => setPayment("card")} icon={<Icon name="card" size={19} />} label="Tarjeta" hint="Stripe" />
                <PaymentRow active={payment === "zelle"} onClick={() => setPayment("zelle")} icon={<Icon name="bank" size={19} />} label="Zelle" hint="subís el comprobante" />
                {payment === "zelle" && (
                  <div className="card" style={{ padding: "12px 14px", fontSize: 12.5, lineHeight: 1.5, background: "var(--cream-alt)", flex: "none" }}>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>Pagá por Zelle a:</div>
                    <div>📧 <b>{store.zelleRecipient}</b></div>
                    <div style={{ color: "rgba(59,10,10,.65)" }}>Titular: {store.zelleName}</div>
                    <div style={{ marginTop: 6, color: "rgba(59,10,10,.65)" }}>
                      Al confirmar te damos el número de pedido para usar como referencia, y subís la foto del comprobante.
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="card" style={{ padding: "12px 14px", fontSize: 12.5, lineHeight: 1.5, background: "var(--cream-alt)", flex: "none" }}>
                🚗 <b>Reservás sin pagar ahora.</b> Confirmamos la fecha de entrega y después te habilitamos el pago (tarjeta o Zelle) desde “Mis pedidos”.
              </div>
            )}

            {/* Discount coupon */}
            <div style={{ flex: "none" }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", marginBottom: 6 }}>
                Código de descuento
              </div>
              {coupon ? (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "var(--cream-alt)", borderRadius: 12, padding: "10px 14px" }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "var(--terracotta)" }}>
                    🏷️ {coupon.code} aplicado
                  </span>
                  <button onClick={removeCoupon} className="btn" style={{ background: "transparent", border: "none", color: "rgba(59,10,10,.6)", fontSize: 12.5, padding: 0 }}>
                    Quitar
                  </button>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    className="field"
                    placeholder="Ej. NAC10"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyCoupon(); } }}
                    style={{ flex: 1, textTransform: "uppercase" }}
                  />
                  <button
                    onClick={applyCoupon}
                    className="btn"
                    disabled={couponBusy || !couponInput.trim()}
                    style={{ background: "var(--ink)", color: "var(--cream)", padding: "0 18px", fontSize: 13, fontWeight: 700, flex: "none" }}
                  >
                    {couponBusy ? "…" : "Aplicar"}
                  </button>
                </div>
              )}
              {couponError && <div style={{ fontSize: 11.5, color: "var(--terracotta)", marginTop: 5 }}>{couponError}</div>}
            </div>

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
                  : storeClosed
                  ? "Tienda cerrada"
                  : fulfillment === "delivery"
                  ? "Reservar pedido →"
                  : payment === "zelle"
                  ? "Continuar con Zelle →"
                  : `Pagar ${fmtCents(grandTotal)}`}
              </button>
              <div style={{ textAlign: "center", fontSize: 11, color: "rgba(59,10,10,.55)", marginTop: 7 }}>
                📅 Fecha tentativa · te confirmamos por WhatsApp/DM
              </div>
            </div>
          </>
        ) : phase === "pay" ? (
          order && order.clientSecret && (
            <div style={{ flex: "none", marginTop: 4 }}>
              <StripePayment
                clientSecret={order.clientSecret}
                totalCents={grandTotal}
                returnUrl={returnUrl}
                onSuccess={() => {
                  clear();
                  router.push(`/app/confirm?order=${order.orderId}`);
                }}
              />
            </div>
          )
        ) : (
          order && (
            <ZelleProof
              orderId={order.orderId}
              orderNum={order.orderNum}
              totalCents={totalCents}
              onDone={() => {
                clear();
                router.push(`/app/confirm?order=${order.orderId}`);
              }}
            />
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

function ZelleProof({
  orderId,
  orderNum,
  totalCents,
  onDone,
}: {
  orderId: string;
  orderNum: string;
  totalCents: number;
  onDone: () => void;
}) {
  const uploadProof = useZelleUpload();
  const store = useStoreConfig();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function pick(f: File | null) {
    setError("");
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setError("Subí una imagen (foto o captura del comprobante).");
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setError("La imagen es muy grande (máx. 5 MB).");
      return;
    }
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      await uploadProof(orderId, file);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
      <div className="card" style={{ padding: "16px 18px", background: "var(--cream-alt)", flex: "none" }}>
        <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 8 }}>Pagá {fmtCents(totalCents)} por Zelle</div>
        <div style={{ fontSize: 13, lineHeight: 1.6 }}>
          <div>📧 Destinatario: <b>{store.zelleRecipient}</b></div>
          <div>👤 Titular: {store.zelleName}</div>
          <div>🔖 Referencia: <b>{orderNum}</b></div>
        </div>
        <div style={{ fontSize: 11.5, color: "rgba(59,10,10,.6)", marginTop: 8 }}>
          Poné el número de pedido como nota/referencia en Zelle para que lo identifiquemos rápido.
        </div>
      </div>

      <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "rgba(59,10,10,.55)", flex: "none" }}>
        Subí la foto del comprobante
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => pick(e.target.files?.[0] ?? null)}
      />

      {preview ? (
        <div style={{ flex: "none" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Comprobante" style={{ width: "100%", borderRadius: 14, maxHeight: 260, objectFit: "cover", border: "1px solid rgba(59,10,10,.15)" }} />
          <button onClick={() => inputRef.current?.click()} className="btn" style={{ marginTop: 8, background: "transparent", border: "1px solid rgba(59,10,10,.25)", padding: "8px 14px", fontSize: 12.5 }}>
            Cambiar imagen
          </button>
        </div>
      ) : (
        <button
          onClick={() => inputRef.current?.click()}
          className="btn"
          style={{ flex: "none", border: "2px dashed rgba(59,10,10,.3)", background: "#fff", borderRadius: 14, padding: 22, fontSize: 13.5, color: "rgba(59,10,10,.7)" }}
        >
          📎 Tocá para elegir una foto o captura
        </button>
      )}

      {error && <div style={{ fontSize: 13, color: "var(--terracotta)", flex: "none" }}>{error}</div>}

      <div style={{ marginTop: "auto", paddingTop: 6, flex: "none" }}>
        <button
          onClick={upload}
          className="btn btn-terracotta"
          disabled={busy || !file}
          style={{ width: "100%", padding: 16, fontSize: 15 }}
        >
          {busy ? "Subiendo…" : "Enviar comprobante"}
        </button>
        <button
          onClick={onDone}
          className="btn"
          style={{ width: "100%", padding: 12, fontSize: 12.5, background: "transparent", color: "rgba(59,10,10,.6)", marginTop: 6 }}
        >
          Subir después
        </button>
      </div>
    </div>
  );
}

function PaymentRow({ active, onClick, icon, label, hint }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; hint: string }) {
  return (
    <button
      onClick={onClick}
      className="btn"
      style={{
        background: "#fff",
        border: `2px solid ${active ? "var(--terracotta)" : "var(--line)"}`,
        borderRadius: 14,
        padding: "13px 16px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        fontSize: 13.5,
        flex: "none",
        color: active ? "var(--terracotta)" : "var(--ink)",
      }}
    >
      <span style={{ display: "flex" }}>{icon}</span>
      <span style={{ flex: 1, fontWeight: 600, textAlign: "left", color: "var(--ink)" }}>{label}</span>
      <span style={{ fontSize: 11.5, color: "rgba(59,10,10,.5)" }}>{hint}</span>
    </button>
  );
}

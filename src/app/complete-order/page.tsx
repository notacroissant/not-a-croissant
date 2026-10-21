"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/context/I18nContext";
import { compressImage, DOC_OPTS } from "@/lib/imageCompress";
import { fmtCents } from "@/lib/format";

type Address = { line1: string; line2: string | null; city: string; zip: string; instructions: string | null };
type Summary = {
  orderNum: string; customerName: string; customerEmail: string; customerPhone: string;
  date: string | null; fulfillment: "delivery" | "pickup"; totalCents: number;
  items: { name: string; qty: number; lineTotalCents: number }[];
  paymentMethod: string; canUploadProof: boolean; proofReceived: boolean;
  address: Address | null; detailsReceived: boolean;
};
const EMPTY = { line1: "", line2: "", city: "New York", zip: "", instructions: "" };
export default function CompleteOrderPage() {
  const { locale } = useI18n(), en = locale === "en";
  const [link, setLink] = useState<{ orderId: string; token: string } | null>(null);
  const [order, setOrder] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [uploading, setUploading] = useState(false);
  const [error, setError] = useState(""), [message, setMessage] = useState("");
  const [name, setName] = useState(""), [email, setEmail] = useState(""), [phone, setPhone] = useState(""), [note, setNote] = useState("");
  const [address, setAddress] = useState(EMPTY), [file, setFile] = useState<File | null>(null);
  useEffect(() => {
    const value = window.location.hash.slice(1);
    const match = value.match(/^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{43})$/);
    if (match) {
      const key = { orderId: match[1], token: match[2] };
      try { sessionStorage.setItem("nac_manual_complete", JSON.stringify(key)); } catch { /* Link remains usable without storage. */ }
      window.history.replaceState(window.history.state, "", "/complete-order");
      setLink(key);
    } else {
      try {
        const stored = JSON.parse(sessionStorage.getItem("nac_manual_complete") || "null");
        if (stored && /^[A-Za-z0-9_-]{1,128}$/.test(stored.orderId) && /^[A-Za-z0-9_-]{43}$/.test(stored.token)) setLink(stored);
        else { setError("Abre el enlace privado que te enviamos para este pedido."); setLoading(false); }
      } catch { setError("Abre el enlace privado que te enviamos para este pedido."); setLoading(false); }
    }
  }, []);

  useEffect(() => {
    if (!link) return;
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/manual-order-complete", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "read", ...link }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "No pudimos abrir el pedido.");
        if (!active) return;
        setOrder(data);
        setName(data.customerName || ""); setEmail(data.customerEmail || ""); setPhone(data.customerPhone || "");
        setAddress(data.address ? { line1: data.address.line1 || "", line2: data.address.line2 || "", city: data.address.city || "New York", zip: data.address.zip || "", instructions: data.address.instructions || "" } : EMPTY);
      } catch (err) { if (active) setError(err instanceof Error ? err.message : "No pudimos abrir el pedido."); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [link]);

  async function save() {
    if (!link || !order || saving) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/manual-order-complete", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", ...link,
          customerName: name, customerEmail: email, customerPhone: phone,
          ...(order.fulfillment === "delivery" ? { address } : {}), note,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No pudimos guardar tus datos.");
      setMessage(en ? "Your details were saved. We will review any address updates." : "Tus datos se guardaron. Revisaremos cualquier cambio de dirección.");
      setOrder(previous => previous ? { ...previous, detailsReceived: true } : previous);
    } catch (err) { setError(err instanceof Error ? err.message : "No pudimos guardar los datos."); }
    finally { setSaving(false); }
  }

  async function upload() {
    if (!link || !order || !file || uploading) return;
    setError(""); setMessage(""); setUploading(true);
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error(en ? "Use a JPG, PNG or WebP image." : "Usa una imagen JPG, PNG o WebP.");
      const small = await compressImage(file, DOC_OPTS);
      const data = new FormData();
      data.append("orderId", link.orderId); data.append("token", link.token); data.append("file", small);
      const res = await fetch("/api/manual-order-proof", { method: "POST", body: data });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "No se pudo subir el comprobante.");
      setFile(null);
      setOrder(previous => previous ? { ...previous, canUploadProof: false, proofReceived: true } : previous);
      setMessage(en ? "Receipt received. We will verify the payment; please do not pay twice." : "Comprobante recibido. Revisaremos el pago; no vuelvas a pagar.");
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo subir el comprobante."); }
    finally { setUploading(false); }
  }

  const field = (title: string, value: string, change: (text: string) => void, extra: Record<string, string> = {}) =>
    <label style={{ display: "grid", gap: 5, fontWeight: 600, fontSize: 13 }}>
      {title}<input className="field" value={value} onChange={event => change(event.target.value)} {...extra} />
    </label>;
  const updateAddress = (key: keyof typeof EMPTY, value: string) => setAddress(a => ({ ...a, [key]: value }));

  return <main style={{ maxWidth: 620, margin: "0 auto", padding: "28px 18px 64px", display: "grid", gap: 16 }}>
    <div style={{ textAlign: "center" }}>
      <h1 className="display" style={{ fontSize: 30 }}>{en ? "Complete your order" : "Completa tu pedido"}</h1>
      <p style={{ color: "var(--text-faint)", fontSize: 14 }}>{en ? "Not a Croissant · Private customer link" : "Not a Croissant · Enlace privado para clientes"}</p>
    </div>
    {loading ? <p role="status">{en ? "Opening order…" : "Abriendo pedido…"}</p> : !order ? <>
      <p role="alert">{error || (en ? "Link unavailable." : "Enlace no disponible.")}</p>
      <Link href="/app">{en ? "Back to store" : "Volver a la tienda"}</Link>
    </> : <>
      <section className="card" style={{ padding: 18, display: "grid", gap: 6 }}>
        <strong>{order.orderNum}</strong>
        <span>{en ? "Total" : "Total"}: <b>{fmtCents(order.totalCents)}</b></span>
        <span>{order.fulfillment === "delivery" ? "Delivery" : "Pickup"} · {order.date || "—"}</span>
        <div style={{ borderTop: "1px solid var(--line-strong)", paddingTop: 8, display: "grid", gap: 6 }}>
          {order.items.map((item, i) => <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
            <span>{item.qty} × {item.name}</span><strong>{fmtCents(item.lineTotalCents)}</strong>
          </div>)}
        </div>
        <small style={{ color: "var(--text-faint)" }}>{en ? "The order and price are already set. This page is only for missing details and payment receipt." : "El pedido y el precio ya están establecidos. Aquí solo completas los datos que falten y el comprobante de pago."}</small>
      </section>
      <section className="card" style={{ padding: 18, display: "grid", gap: 14 }}>
        <h2 style={{ fontSize: 19, margin: 0 }}>{en ? "Your contact details" : "Tus datos"}</h2>
        {field(en ? "Name" : "Nombre", name, setName, { autoComplete: "name", required: "true" })}
        {field(en ? "Email (optional)" : "Correo electrónico (opcional)", email, setEmail, { type: "email", autoComplete: "email" })}
        {field(en ? "Phone (optional)" : "Teléfono (opcional)", phone, setPhone, { type: "tel", autoComplete: "tel" })}
        {order.fulfillment === "delivery" && <>
          <h3 style={{ fontSize: 15, margin: 0 }}>{en ? "Delivery address" : "Dirección de entrega"}</h3>
          {field(en ? "Street and number" : "Calle y número", address.line1, v => updateAddress("line1", v))}
          {field(en ? "Apartment / floor" : "Apartamento / piso", address.line2, v => updateAddress("line2", v))}
          {field(en ? "City" : "Ciudad", address.city, v => updateAddress("city", v))}
          {field(en ? "ZIP code" : "Código postal", address.zip, v => updateAddress("zip", v))}
          {field(en ? "Delivery instructions" : "Instrucciones de entrega", address.instructions, v => updateAddress("instructions", v))}
          <small style={{ color: "var(--text-faint)" }}>{en ? "Any address change will be reviewed before affecting delivery." : "Cualquier cambio de dirección se revisará antes de afectar al reparto."}</small>
        </>}
        <label style={{ display: "grid", gap: 5, fontSize: 13, fontWeight: 600 }}>
          {en ? "Anything else we need to know? (optional)" : "¿Algo más que debamos saber? (opcional)"}
          <textarea className="field" rows={3} maxLength={600} value={note} onChange={event => setNote(event.target.value)} />
        </label>
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()} style={{ padding: 14 }}>
          {saving ? (en ? "Saving…" : "Guardando…") : (en ? "Save my details" : "Guardar mis datos")}
        </button>
      </section>
      {order.paymentMethod === "zelle" && <section className="card" style={{ padding: 18, display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 19, margin: 0 }}>{en ? "Zelle receipt" : "Comprobante de Zelle"}</h2>
        {order.proofReceived ? <p role="status">{en ? "We already received your receipt. We will check it." : "Ya recibimos tu comprobante. Vamos a revisarlo."}</p>
          : order.canUploadProof ? <>
            <p style={{ fontSize: 13, margin: 0 }}>{en ? "If you already transferred, add a screenshot with the amount, date and confirmation number. Uploading is not proof that the bank payment cleared." : "Si ya hiciste la transferencia, sube una captura donde se vea importe, fecha y número de confirmación. La verificación bancaria es posterior."}</p>
            <input aria-label={en ? "Zelle receipt image" : "Foto del comprobante Zelle"} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => setFile(event.target.files?.[0] || null)} />
            <button type="button" className="btn btn-terracotta" disabled={!file || uploading} onClick={() => void upload()} style={{ padding: 14 }}>
              {uploading ? (en ? "Uploading…" : "Subiendo…") : (en ? "Send receipt" : "Enviar comprobante")}
            </button>
          </> : <p>{en ? "Receipt submission is closed for this order." : "Ya no se admiten comprobantes para este pedido."}</p>}
      </section>}
      {message && <p role="status" style={{ fontWeight: 700, color: "var(--terracotta)" }}>{message}</p>}
      {error && <p role="alert" style={{ color: "var(--terracotta)" }}>{error}</p>}
      <p style={{ fontSize: 12, color: "var(--text-faint)" }}>{en ? "Only share this private link with the person who placed the order. You cannot change products, prices or payment status here." : "No compartas este enlace privado con otras personas. Aquí no se pueden cambiar productos, precios ni estados de pago."}</p>
    </>}
  </main>;
}

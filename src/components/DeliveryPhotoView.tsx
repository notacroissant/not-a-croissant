"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";

type Access = { orderId: string; token?: string } | { token: string; orderId?: string };
export default function DeliveryPhotoView({ access, locale }: { access: Access; locale: "en" | "es" }) {
  const { getToken } = useAuth();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const en = locale === "en";
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  async function open() {
    if (url) { setUrl(""); return; }
    setBusy(true);
    setFailed(false);
    try {
      const path = access.token ? (access.orderId ? "/api/manual-order-complete" : "/api/guest/access") : "/api/orders/delivery-photo";
      const token = access.token ? null : await getToken();
      const response = await fetch(path, { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
        body: JSON.stringify({ ...access, action: "delivery-photo" }) });
      if (!response.ok || response.headers.get("content-type") !== "image/jpeg") throw new Error();
      setUrl(URL.createObjectURL(await response.blob()));
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <section style={{ marginBlock: 12, display: "grid", gap: 10, minWidth: 0 }}>
    <button type="button" className="btn btn-terracotta" disabled={busy} onClick={open}>
      {busy ? (en ? "Loading…" : "Cargando…") : url ? (en ? "Hide photo" : "Ocultar foto") : (en ? "View delivery photo" : "Ver foto de entrega")}
    </button>
    {failed && <p role="alert">{en ? "Unable to load the photo. Reopen your private order to try again." : "No se pudo cargar la foto. Vuelve a abrir tu pedido privado para reintentar."}</p>}
    {url && /* eslint-disable-next-line @next/next/no-img-element */
      <img src={url} alt={en ? "Where your order was left" : "Lugar donde se dejó tu pedido"} style={{ width: "100%", borderRadius: 12, maxHeight: "65vh", objectFit: "contain" }} />}
  </section>;
}

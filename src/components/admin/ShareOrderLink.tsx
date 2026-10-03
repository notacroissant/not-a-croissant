"use client";

import { useState } from "react";
import Icon from "@/components/ui/Icon";

export default function ShareOrderLink() {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState("");
  async function copy() {
    const url = `${window.location.origin}/order`;
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { setFallback(url); }
  }
  return <div style={{ flex: "none" }}>
    <button type="button" onClick={copy} className="btn" style={{ width: "100%", padding: 13, fontSize: 14, background: "var(--cream-alt)", color: "var(--ink)", border: "1px solid var(--line-strong)", display: "flex", justifyContent: "center", alignItems: "center", gap: 8 }}>
      <Icon name={copied ? "check" : "bag"} size={16} />{copied ? "Enlace copiado" : "Copiar enlace de pedido · Zelle"}
    </button>
    {fallback && <label style={{ display: "block", fontSize: 13, marginTop: 6 }}>Copia este enlace<input className="field" readOnly value={fallback} onFocus={e => e.target.select()} /></label>}
    <span role="status" className="sr-only">{copied ? "Enlace de pedido copiado. Ya puedes compartirlo con el cliente." : ""}</span>
  </div>;
}

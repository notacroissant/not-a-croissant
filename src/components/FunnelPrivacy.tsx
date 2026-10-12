"use client";
import { useEffect, useState } from "react";
import { funnelOptedOut, setFunnelOptOut } from "@/lib/funnelClient";
export default function FunnelPrivacy({ en }: { en: boolean }) {
  const [disabled, setDisabled] = useState<boolean | null>(null);
  useEffect(() => { setDisabled(funnelOptedOut()); }, []);
  return <div>
    <button type="button" className="btn btn-outline" disabled={disabled === null} onClick={() => { setFunnelOptOut(!disabled); setDisabled(funnelOptedOut()); }}>
      {disabled ? (en ? "Allow purchase journey measurement" : "Permitir la medición del recorrido de compra") : (en ? "Turn off purchase journey measurement" : "Desactivar la medición del recorrido de compra")}
    </button>
    <p role="status" style={{ fontSize: 12 }}>{disabled === null ? "" : en ? `Purchase journey measurement is ${disabled ? "off" : "on"} in this browser. Browser privacy signals take priority.` : `La medición del recorrido de compra está ${disabled ? "desactivada" : "activada"} en este navegador. Las señales de privacidad del navegador tienen prioridad.`}</p>
  </div>;
}

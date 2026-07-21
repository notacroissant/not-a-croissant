import Link from "next/link";
import type { ReactNode } from "react";

export function LH({ children }: { children: ReactNode }) {
  return <h2 style={{ fontSize: 20, fontWeight: 700, margin: "28px 0 10px" }}>{children}</h2>;
}

export function LP({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: 15, lineHeight: 1.7, color: "rgba(59,10,10,.85)", margin: "0 0 12px" }}>{children}</p>;
}

export default function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "36px clamp(20px,5vw,40px) 80px" }}>
      <Link href="/" style={{ fontSize: 13.5, color: "var(--terracotta)", fontWeight: 700 }}>← Volver al sitio</Link>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="Not a Croissant" style={{ height: 48, display: "block", margin: "22px 0 14px" }} />
      <h1 className="display" style={{ fontSize: "clamp(32px,6vw,46px)", lineHeight: 1.05, margin: 0 }}>{title}</h1>
      <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.5)", margin: "8px 0 20px" }}>Última actualización: {updated}</div>
      {children}
      <p style={{ fontSize: 12.5, color: "rgba(59,10,10,.5)", lineHeight: 1.6, marginTop: 32, borderTop: "1px solid rgba(59,10,10,.15)", paddingTop: 16 }}>
        Este documento es informativo y puede actualizarse. Para dudas escribinos. Te recomendamos revisar estos términos con un profesional antes de considerarlos definitivos.
      </p>
    </main>
  );
}

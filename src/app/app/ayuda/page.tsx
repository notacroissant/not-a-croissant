"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import PageHeader from "@/components/ui/PageHeader";
import { HELP, ROLE_TITLE, ROLE_TAGLINE, type GuideRole } from "@/lib/panelGuide";
import { resetTour } from "@/components/admin/PanelTour";

/**
 * Ayuda por rol: qué puede hacer cada persona en el panel, para consultar
 * siempre (no sólo el primer día). El mismo contenido que el recorrido de
 * bienvenida, en formato lectura. Un cliente no tiene panel, así que aquí sólo
 * llega el equipo; a un cliente lo mandamos a su cuenta.
 */
export default function AyudaPage() {
  const { user, profile, isStaff, isDriver } = useAuth();
  const router = useRouter();
  const [repetido, setRepetido] = useState(false);

  const role: GuideRole | null = profile?.role === "admin" || profile?.role === "editor"
    ? (profile.role as GuideRole)
    : profile?.role === "driver"
      ? "driver"
      : null;

  // Un cliente no tiene guía de panel.
  if (profile && role === null) {
    return (
      <div style={{ padding: 24 }}>
        <PageHeader eyebrow="Ayuda" title="Tu cuenta" subtitle="Aquí gestionas tus pedidos y tus datos." />
        <div style={{ padding: "0 20px" }}>
          <Link href="/app/account" className="btn btn-terracotta" style={{ display: "inline-block", padding: "10px 18px" }}>
            Ir a Mi cuenta
          </Link>
        </div>
      </div>
    );
  }

  if (!role) {
    return <div style={{ padding: 24, color: "rgba(59,10,10,.6)" }}>Cargando…</div>;
  }

  const bloques = HELP[role];
  const volver = isStaff ? "/app/admin" : isDriver ? "/app/driver" : "/app";

  return (
    <div style={{ paddingBottom: 40 }}>
      <PageHeader
        eyebrow="Ayuda"
        title={`Guía · ${ROLE_TITLE[role]}`}
        subtitle={ROLE_TAGLINE[role]}
        right={
          <Link href={volver} style={{ fontSize: 13, fontWeight: 700, color: "var(--terracotta)", textDecoration: "none" }}>
            ← Al panel
          </Link>
        }
      />

      <div style={{ padding: "8px 20px 0", display: "flex", flexDirection: "column", gap: 14 }}>
        {bloques.map((b) => (
          <div key={b.heading} className="card" style={{ padding: 16 }}>
            <div style={{ fontWeight: 800, fontSize: 15.5, color: "var(--ink)", marginBottom: b.can.length || b.cant?.length ? 8 : 0 }}>
              {b.heading}
            </div>
            {b.can.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 5 }}>
                {b.can.map((c, k) => (
                  <li key={k} style={{ fontSize: 13.5, lineHeight: 1.5, color: "rgba(59,10,10,.8)" }}>{c}</li>
                ))}
              </ul>
            )}
            {b.cant && b.cant.length > 0 && (
              <div style={{ marginTop: b.can.length ? 10 : 0 }}>
                <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(59,10,10,.45)", marginBottom: 4 }}>
                  No {b.can.length ? "" : "ves"}
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 5 }}>
                  {b.cant.map((c, k) => (
                    <li key={k} style={{ fontSize: 13.5, lineHeight: 1.5, color: "rgba(59,10,10,.55)" }}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}

        {/* Repetir el recorrido guiado desde aquí. */}
        {user && (
          <button
            type="button"
            onClick={() => {
              resetTour(user.uid);
              setRepetido(true);
              router.push(volver);
            }}
            className="btn"
            style={{ background: "#fff", border: "1px solid rgba(59,10,10,.2)", color: "var(--ink)", padding: "11px 16px", fontSize: 13.5, fontWeight: 700, marginTop: 4 }}
          >
            {repetido ? "Abriendo el recorrido…" : "↻ Ver el recorrido guiado otra vez"}
          </button>
        )}
      </div>
    </div>
  );
}

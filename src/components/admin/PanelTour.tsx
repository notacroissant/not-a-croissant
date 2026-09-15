"use client";

import { useCallback, useEffect, useState } from "react";
import { TOUR, type GuideRole } from "@/lib/panelGuide";

/**
 * Recorrido de bienvenida, una sola vez, con un foco sobre las zonas reales del
 * panel. Cada paso se ancla por `data-tour` (ver panelGuide.ts); si el elemento
 * no está montado, el paso se muestra centrado en vez de apuntar al vacío.
 *
 * Se marca visto en localStorage por uid: es un onboarding, no un ajuste que
 * deba viajar entre dispositivos, y así no toca Firestore ni sus reglas. Se
 * puede volver a ver desde Ayuda con el botón "repetir el recorrido".
 */

const KEY = (uid: string) => `nac-tour-v1-${uid}`;

/** ¿Ya lo vio esta persona? Se exporta para que Ayuda pueda ofrecer repetirlo. */
export function tourSeen(uid: string): boolean {
  try {
    return !!localStorage.getItem(KEY(uid));
  } catch {
    return true; // sin localStorage, no insistimos
  }
}

/** Reinicia el recorrido (lo llama Ayuda). */
export function resetTour(uid: string) {
  try {
    localStorage.removeItem(KEY(uid));
  } catch {
    /* ignore */
  }
}

export default function PanelTour({ role, uid, force }: { role: GuideRole; uid: string; force?: number }) {
  const steps = TOUR[role] ?? [];
  const [i, setI] = useState(0);
  const [show, setShow] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // Arranca solo la primera vez; `force` (un nonce) lo reabre desde Ayuda.
  useEffect(() => {
    if (force) {
      setI(0);
      setShow(true);
      return;
    }
    if (!tourSeen(uid)) {
      setI(0);
      setShow(true);
    }
  }, [uid, force]);

  const step = steps[i];

  // Posición del elemento resaltado, recalculada por si algo se mueve.
  useEffect(() => {
    if (!show || !step?.anchor) {
      setRect(null);
      return;
    }
    const update = () => {
      const el = Array.from(document.querySelectorAll(`[data-tour="${step.anchor}"]`)).find(node => node.getClientRects().length > 0);
      setRect(el ? el.getBoundingClientRect() : null);
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [show, step, i]);

  const cerrar = useCallback(() => {
    try {
      localStorage.setItem(KEY(uid), String(Date.now()));
    } catch {
      /* ignore */
    }
    setShow(false);
  }, [uid]);

  if (!show || !step) return null;
  const last = i === steps.length - 1;
  const pad = 8;

  // El globo va encima de la zona si está en la mitad inferior (la barra), y
  // debajo si está arriba. Sin ancla, centrado.
  const belowHalf = rect ? rect.top > window.innerHeight / 2 : false;

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 200 }}
      role="dialog"
      aria-modal="true"
      aria-label="Recorrido del panel"
    >
      {/* El foco: un recorte transparente sobre la zona, con todo lo demás
          oscurecido por una sombra enorme. Si no hay zona, oscurece todo. */}
      {rect ? (
        <div
          style={{
            position: "fixed",
            left: rect.left - pad,
            top: rect.top - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            borderRadius: 16,
            boxShadow: "0 0 0 9999px rgba(20, 6, 6, 0.72)",
            transition: "all .25s cubic-bezier(0.2,0.8,0.3,1)",
            pointerEvents: "none",
          }}
        />
      ) : (
        <div style={{ position: "fixed", inset: 0, background: "rgba(20, 6, 6, 0.72)" }} />
      )}

      {/* El globo con el texto del paso. */}
      <div
        style={{
          position: "fixed",
          left: 16,
          right: 16,
          ...(rect
            ? belowHalf
              ? { bottom: window.innerHeight - rect.top + pad + 12 }
              : { top: rect.bottom + pad + 12 }
            : { top: "50%", transform: "translateY(-50%)" }),
          maxWidth: 420,
          margin: "0 auto",
          background: "#fffaf1",
          borderRadius: 18,
          padding: "18px 20px",
          boxShadow: "0 18px 50px rgba(20,6,6,.4)",
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--terracotta)" }}>
          {i + 1} de {steps.length}
        </div>
        <div style={{ fontSize: 19, fontWeight: 800, margin: "5px 0 6px", color: "var(--ink)" }}>{step.title}</div>
        <p style={{ fontSize: 14, lineHeight: 1.55, color: "rgb(var(--ink-rgb) / .78)", margin: 0 }}>{step.body}</p>

        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 16 }}>
          {!last && (
            <button
              type="button"
              onClick={cerrar}
              style={{ background: "none", border: "none", color: "var(--text-faint)", fontSize: 13, fontWeight: 600, cursor: "pointer", padding: 0, fontFamily: "inherit" }}
            >
              Saltar
            </button>
          )}
          <div style={{ flex: 1 }} />
          {i > 0 && (
            <button
              type="button"
              onClick={() => setI((n) => n - 1)}
              className="btn"
              style={{ background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .2)", color: "var(--ink)", padding: "9px 14px", fontSize: 13, fontWeight: 700 }}
            >
              Atrás
            </button>
          )}
          <button
            type="button"
            onClick={() => (last ? cerrar() : setI((n) => n + 1))}
            className="btn btn-terracotta"
            style={{ padding: "9px 18px", fontSize: 13, fontWeight: 700 }}
          >
            {last ? "Empezar" : "Siguiente"}
          </button>
        </div>
      </div>
    </div>
  );
}

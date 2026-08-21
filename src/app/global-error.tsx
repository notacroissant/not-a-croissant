"use client";

import Icon from "@/components/ui/Icon";

/**
 * Branded last-resort error screen (replaces Next's default white page when the
 * root layout itself crashes). Must render its own <html>/<body>.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#f6efe4",
          color: "#1c1816",
          fontFamily: "-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif",
          textAlign: "center",
          padding: 24,
        }}
      >
        <div style={{ maxWidth: 380 }}>
          <div style={{ color: "var(--terracotta)" }}><Icon name="medialuna" size={56} stroke={1.4} /></div>
          <h1 style={{ fontSize: 22, margin: "14px 0 8px" }}>Uy, algo se quemó en el horno</h1>
          <p style={{ fontSize: 14, lineHeight: 1.6, color: "rgb(var(--ink-rgb) / .7)", margin: "0 0 18px" }}>
            Hubo un error inesperado. Prueba de nuevo — si sigue pasando, escríbenos y lo arreglamos.
            <br />
            <span style={{ fontSize: 12.5, fontStyle: "italic" }}>Something went wrong. Please try again.</span>
          </p>
          <button
            onClick={reset}
            style={{
              background: "#1c1816",
              color: "#f6efe4",
              border: 0,
              borderRadius: 999,
              padding: "12px 26px",
              fontSize: 14,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Reintentar · Retry
          </button>
        </div>
      </body>
    </html>
  );
}

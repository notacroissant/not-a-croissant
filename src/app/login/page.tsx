"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { AppleGlyph, GoogleGlyph } from "@/components/ui/BrandGlyphs";

function friendlyError(code: string): string {
  if (code.includes("invalid-credential") || code.includes("wrong-password"))
    return "Email o contraseña incorrectos.";
  if (code.includes("email-already-in-use")) return "Ese email ya tiene una cuenta.";
  if (code.includes("weak-password")) return "La contraseña debe tener al menos 6 caracteres.";
  if (code.includes("invalid-email")) return "Email inválido.";
  if (code.includes("popup-closed")) return "Se cerró la ventana antes de terminar.";
  if (code.includes("unauthorized-domain"))
    return "Este dominio no está autorizado en Firebase (Authentication → Settings → Authorized domains).";
  if (code.includes("operation-not-allowed"))
    return "Ese método de acceso no está habilitado en Firebase (Authentication → Sign-in method).";
  if (code.includes("network-request-failed")) return "Problema de conexión. Probá de nuevo.";
  if (code.includes("too-many-requests")) return "Demasiados intentos. Esperá un momento y probá de nuevo.";
  return "Algo salió mal. Probá de nuevo.";
}

function LoginInner() {
  const { user, loading, signInEmail, signUpEmail, signInGoogle, signInApple } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/app";

  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!loading && user) router.replace(next);
  }, [loading, user, router, next]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      // Redirect handled by the effect once `user` updates.
    } catch (e) {
      const code = (e as { code?: string })?.code ?? String(e);
      setError(friendlyError(code));
      setBusy(false);
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(() =>
      mode === "login" ? signInEmail(email, password) : signUpEmail(name, email, password)
    );
  };

  return (
    <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", background: "var(--surface)", padding: 20 }}>
      <div
        style={{
          width: "100%",
          maxWidth: 400,
          background: "var(--cream)",
          borderRadius: 28,
          padding: "36px 28px",
          boxShadow: "0 10px 40px rgba(59,10,10,.1)",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Not a Croissant" style={{ height: 64, alignSelf: "center", marginBottom: 6 }} />
        <div className="display" style={{ fontSize: 26, textAlign: "center", lineHeight: 1.05 }}>
          {mode === "login" ? (
            <>Bienvenida<br />de vuelta</>
          ) : (
            <>Creá tu<br />cuenta</>
          )}
        </div>
        <div style={{ fontSize: 13.5, color: "rgba(59,10,10,.65)", textAlign: "center", marginBottom: 10 }}>
          {mode === "login" ? "Entra para ordenar y seguir tus pedidos" : "Ordená y seguí tus medialunas en vivo"}
        </div>

        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {mode === "signup" && (
            <input
              className="field"
              type="text"
              placeholder="Nombre"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          )}
          <input
            className="field"
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            className="field"
            type="password"
            placeholder="Contraseña"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {error && <div style={{ color: "var(--terracotta)", fontSize: 13, textAlign: "center" }}>{error}</div>}
          <button type="submit" className="btn btn-primary" disabled={busy} style={{ padding: 16, fontSize: 15 }}>
            {busy ? "..." : mode === "login" ? "Entrar" : "Crear cuenta"}
          </button>
        </form>

        <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "4px 0" }}>
          <div style={{ flex: 1, height: 1, background: "rgba(59,10,10,.15)" }} />
          <span style={{ fontSize: 12, color: "rgba(59,10,10,.5)" }}>o</span>
          <div style={{ flex: 1, height: 1, background: "rgba(59,10,10,.15)" }} />
        </div>

        <button
          onClick={() => run(signInApple)}
          disabled={busy}
          className="btn"
          style={{ background: "#000", color: "#fff", padding: 15, fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 9 }}
        >
          <AppleGlyph />
          Continuar con Apple
        </button>
        <button
          onClick={() => run(signInGoogle)}
          disabled={busy}
          className="btn"
          style={{ background: "#fff", border: "1px solid var(--line-strong)", color: "var(--ink)", padding: 15, fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 9 }}
        >
          <GoogleGlyph />
          Continuar con Google
        </button>

        <div style={{ textAlign: "center", fontSize: 12.5, color: "rgba(59,10,10,.55)", marginTop: 6 }}>
          {mode === "login" ? (
            <>
              ¿Primera vez?{" "}
              <span onClick={() => { setMode("signup"); setError(""); }} style={{ color: "var(--terracotta)", fontWeight: 700, cursor: "pointer" }}>
                Crear cuenta
              </span>
            </>
          ) : (
            <>
              ¿Ya tenés cuenta?{" "}
              <span onClick={() => { setMode("login"); setError(""); }} style={{ color: "var(--terracotta)", fontWeight: 700, cursor: "pointer" }}>
                Entrar
              </span>
            </>
          )}
        </div>
        <Link href="/" style={{ textAlign: "center", fontSize: 12.5, color: "rgba(59,10,10,.5)", marginTop: 2 }}>
          ← Volver al sitio
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", display: "grid", placeItems: "center" }}><div className="spinner" /></div>}>
      <LoginInner />
    </Suspense>
  );
}

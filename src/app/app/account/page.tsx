"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";

export default function AccountPage() {
  const { user, profile, isAdmin, isDriver, logout } = useAuth();
  const router = useRouter();

  const name = profile?.name || user?.displayName || "Cliente";
  const email = profile?.email || user?.email || "";
  const notify = profile?.notifyBatches ?? true;

  async function toggleNotify() {
    if (!user) return;
    await updateDoc(doc(db, "users", user.uid), { notifyBatches: !notify });
  }

  async function doLogout() {
    await logout();
    router.replace("/login");
  }

  return (
    <>
      <div style={{ padding: "14px 20px 4px" }}>
        <div className="display" style={{ fontSize: 22 }}>
          Mi cuenta
        </div>
      </div>
      <div style={{ padding: "8px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12 }}>
        {/* profile card */}
        <div className="card" style={{ padding: 18, display: "flex", gap: 14, alignItems: "center" }}>
          <div style={{ width: 52, height: 52, borderRadius: "50%", background: "var(--cream-alt)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22 }}>
            {name.charAt(0).toUpperCase() || "👩"}
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{name}</div>
            <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.6)" }}>{email}</div>
          </div>
        </div>

        {/* settings list */}
        <div className="card" style={{ overflow: "hidden" }}>
          <Row label="📍 Pickup favorito" value={profile?.defaultPickup || "Williamsburg"} border />
          <Row label="💳 Método de pago" value="Stripe · Apple/Google Pay" border />
          <div style={{ padding: "15px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14 }}>
            <span style={{ fontWeight: 600 }}>🔔 Avisos de horneada</span>
            <button
              onClick={toggleNotify}
              className="btn"
              style={{
                background: notify ? "var(--terracotta)" : "rgba(59,10,10,.12)",
                color: notify ? "#fff" : "rgba(59,10,10,.6)",
                padding: "6px 14px",
                fontSize: 12.5,
              }}
            >
              {notify ? "Activados" : "Desactivados"}
            </button>
          </div>
        </div>

        {/* subscription teaser */}
        <div style={{ background: "var(--cream-alt)", borderRadius: 18, padding: 18 }}>
          <div style={{ fontWeight: 700, fontSize: 14.5 }}>🥐 Suscripción semanal</div>
          <div style={{ fontSize: 12.5, color: "rgba(59,10,10,.65)", marginTop: 4, lineHeight: 1.5 }}>
            Caja recurrente en tu puerta. Próximamente — te avisamos primero.
          </div>
        </div>

        {isAdmin && (
          <Link
            href="/app/admin"
            className="btn btn-primary"
            style={{ textAlign: "center", padding: 14, fontSize: 13.5 }}
          >
            🔥 Ir al panel del obrador
          </Link>
        )}
        {isDriver && (
          <Link
            href="/app/driver"
            className="btn"
            style={{ textAlign: "center", padding: 14, fontSize: 13.5, background: "var(--terracotta)", color: "#fff" }}
          >
            🚗 Panel de reparto
          </Link>
        )}

        <button
          onClick={doLogout}
          className="btn"
          style={{
            marginTop: "auto",
            textAlign: "center",
            border: "1px solid rgba(59,10,10,.25)",
            background: "transparent",
            borderRadius: 999,
            padding: 14,
            fontSize: 13.5,
            color: "rgba(59,10,10,.7)",
          }}
        >
          Cerrar sesión
        </button>
      </div>
    </>
  );
}

function Row({ label, value, border }: { label: string; value: string; border?: boolean }) {
  return (
    <div
      style={{
        padding: "15px 18px",
        borderBottom: border ? "1px solid rgba(59,10,10,.08)" : "none",
        display: "flex",
        justifyContent: "space-between",
        fontSize: 14,
      }}
    >
      <span style={{ fontWeight: 600 }}>{label}</span>
      <span style={{ color: "rgba(59,10,10,.55)", fontSize: 13 }}>{value}</span>
    </div>
  );
}

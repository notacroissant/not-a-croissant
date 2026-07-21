"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { fmtCents } from "@/lib/format";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import Mascot from "@/components/Mascot";

export default function ShopPage() {
  const { qty, setQty, count, totalCents, hasItems, catalog } = useCart();
  const products = catalog.filter((p) => p.active !== false);
  const { user, profile } = useAuth();
  const router = useRouter();

  const firstName =
    (profile?.name || user?.displayName || "").trim().split(" ")[0] || "👋";

  return (
    <>
      {/* header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 20px 6px" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Not a Croissant" style={{ height: 38, margin: "-4px 0" }} />
        <Link
          href="/app/checkout"
          onClick={(e) => {
            if (!hasItems) e.preventDefault();
          }}
          aria-label="Ir al checkout"
          style={{
            position: "relative",
            width: 46,
            height: 46,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: hasItems ? 1 : 0.55,
            transition: "opacity .2s, transform .2s",
          }}
        >
          <Mascot size={38} />
          {hasItems && (
            <span
              style={{
                position: "absolute",
                top: -4,
                right: -4,
                background: "var(--terracotta)",
                color: "#fff",
                fontSize: 11,
                fontWeight: 700,
                borderRadius: 999,
                padding: "1px 6px",
              }}
            >
              {count}
            </span>
          )}
        </Link>
      </div>

      <div style={{ padding: "6px 20px 0", flex: 1, display: "flex", flexDirection: "column", gap: 11, overflowY: "auto" }}>
        <div className="display" style={{ fontSize: 24, lineHeight: 1 }}>
          Hola, {firstName} 👋
        </div>
        <div style={{ fontSize: 13, color: "rgba(59,10,10,.65)" }}>
          Horneada del viernes · pedidos hasta el jueves 12h
        </div>

        {products.map((p) => (
          <div
            key={p.id}
            className="card"
            style={{ padding: "14px 16px", display: "flex", gap: 14, alignItems: "center", flex: "none" }}
          >
            <div
              style={{
                width: 56,
                height: 56,
                background:
                  "repeating-linear-gradient(45deg,rgba(59,10,10,.08) 0 8px,transparent 8px 16px)",
                borderRadius: 12,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 24,
                overflow: "hidden",
              }}
            >
              {p.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.imageUrl} alt={p.nameEs} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                p.emoji
              )}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>{p.nameEs}</div>
              <div style={{ fontSize: 12, color: "rgba(59,10,10,.6)" }}>{p.sub}</div>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                background: "var(--cream-alt)",
                borderRadius: 999,
                padding: "7px 12px",
                fontWeight: 700,
                fontSize: 15,
              }}
            >
              <span
                onClick={() => setQty(p.id, -1)}
                style={{ color: "var(--terracotta)", fontSize: 19, cursor: "pointer", userSelect: "none", lineHeight: 1 }}
              >
                −
              </span>
              <span style={{ minWidth: 14, textAlign: "center" }}>{qty[p.id] || 0}</span>
              <span
                onClick={() => setQty(p.id, 1)}
                style={{ color: "var(--terracotta)", fontSize: 19, cursor: "pointer", userSelect: "none", lineHeight: 1 }}
              >
                +
              </span>
            </div>
          </div>
        ))}

        {hasItems && (
          <div style={{ padding: "4px 0 14px", flex: "none" }}>
            <button
              onClick={() => router.push("/app/checkout")}
              className="btn btn-primary"
              style={{
                width: "100%",
                padding: "16px 22px",
                display: "flex",
                justifyContent: "space-between",
                fontSize: 15,
              }}
            >
              <span>Ir al checkout</span>
              <span>{fmtCents(totalCents)}</span>
            </button>
          </div>
        )}
      </div>
    </>
  );
}

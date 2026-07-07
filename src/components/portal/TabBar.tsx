"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/app", label: "Tienda", icon: "🥐", exact: true },
  { href: "/app/orders", label: "Pedidos", icon: "📦", exact: false },
  { href: "/app/account", label: "Cuenta", icon: "👤", exact: false },
];

export default function TabBar() {
  const pathname = usePathname();
  const active = "var(--terracotta)";
  const inactive = "rgba(59,10,10,.45)";

  return (
    <nav
      style={{
        display: "flex",
        justifyContent: "space-around",
        padding: "10px 0 max(6px, env(safe-area-inset-bottom))",
        borderTop: "1px solid rgba(59,10,10,.12)",
        background: "var(--cream)",
        flex: "none",
      }}
    >
      {TABS.map((t) => {
        const isActive = t.exact ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            style={{
              textAlign: "center",
              fontSize: 11,
              fontWeight: 700,
              color: isActive ? active : inactive,
            }}
          >
            <div style={{ fontSize: 20 }}>{t.icon}</div>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

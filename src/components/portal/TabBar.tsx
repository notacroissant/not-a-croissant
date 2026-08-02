"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon, { type IconName } from "@/components/ui/Icon";

const TABS: { href: string; label: string; icon: IconName; exact: boolean }[] = [
  { href: "/app", label: "Tienda", icon: "store", exact: true },
  { href: "/app/orders", label: "Pedidos", icon: "box", exact: false },
  { href: "/app/account", label: "Cuenta", icon: "user", exact: false },
];

export default function TabBar() {
  const pathname = usePathname();
  const active = "var(--terracotta)";
  const inactive = "rgba(59,10,10,.42)";

  return (
    <nav
      className="portal-nav"
      style={{
        display: "flex",
        justifyContent: "space-around",
        padding: "8px 0 max(6px, env(safe-area-inset-bottom))",
        borderTop: "1px solid var(--line)",
        background: "rgba(246,239,228,.92)",
        backdropFilter: "saturate(1.2) blur(8px)",
        WebkitBackdropFilter: "saturate(1.2) blur(8px)",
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
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 4,
              padding: "6px 20px",
              fontSize: 10.5,
              fontWeight: 700,
              letterSpacing: ".02em",
              color: isActive ? active : inactive,
            }}
          >
            <Icon name={t.icon} size={22} stroke={isActive ? 2.1 : 1.7} />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

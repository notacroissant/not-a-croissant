"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon, { type IconName } from "@/components/ui/Icon";
import { useI18n } from "@/context/I18nContext";
import type { MessageKey } from "@/lib/i18n";

const TABS: { href: string; labelKey: MessageKey; icon: IconName; exact: boolean }[] = [
  { href: "/app", labelKey: "nav.store", icon: "store", exact: true },
  { href: "/app/orders", labelKey: "nav.orders", icon: "box", exact: false },
  { href: "/app/account", labelKey: "nav.account", icon: "user", exact: false },
];

export default function TabBar() {
  const pathname = usePathname();
  const { t } = useI18n();
  const active = "var(--terracotta)";
  const inactive = "rgb(var(--ink-rgb) / .42)";

  return (
    <nav
      className="portal-nav"
      style={{
        display: "flex",
        justifyContent: "space-around",
        padding: "8px 0 max(6px, env(safe-area-inset-bottom))",
        borderTop: "1px solid var(--line)",
        background: "rgb(var(--cream-rgb) / .92)",
        backdropFilter: "saturate(1.2) blur(8px)",
        WebkitBackdropFilter: "saturate(1.2) blur(8px)",
        flex: "none",
      }}
    >
      {TABS.map((tab) => {
        const isActive = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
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
            <Icon name={tab.icon} size={22} stroke={isActive ? 2.1 : 1.7} />
            {t(tab.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}

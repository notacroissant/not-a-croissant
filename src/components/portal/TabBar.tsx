"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon, { type IconName } from "@/components/ui/Icon";
import { useI18n } from "@/context/I18nContext";
import { useAuth } from "@/context/AuthContext";
import { accountWorkspace } from "@/lib/accountWorkspace";
import type { MessageKey } from "@/lib/i18n";

type Tab = { href: string; labelKey?: MessageKey; label?: string; icon: IconName; exact: boolean };

const TABS: Tab[] = [
  { href: "/app", labelKey: "nav.store", icon: "store", exact: true },
  { href: "/app/orders", labelKey: "nav.orders", icon: "box", exact: false },
  { href: "/app/account", labelKey: "nav.account", icon: "user", exact: false },
];

/**
 * Sin sesión: la tienda y una puerta.
 *
 * Ahora la tienda se puede mirar sin cuenta, así que quien no ha entrado
 * también ve esta barra. "Pedidos" y "Cuenta" no le llevarían a ninguna parte
 * —las dos rebotan al login— y una pestaña que rebota es una pestaña rota. En
 * su lugar, una que dice lo que va a pasar.
 */
const TABS_SIN_SESION: Tab[] = [
  { href: "/app", labelKey: "nav.store", icon: "store", exact: true },
  { href: "/login?next=%2Fapp", labelKey: "login.signIn", icon: "user", exact: false },
];

export default function TabBar({ placement = "tabs" }: { placement?: "tabs" | "header" }) {
  const pathname = usePathname();
  const { t, locale } = useI18n();
  const { user, profile, isGuest, loading } = useAuth();
  // Mientras se sabe quién es, la barra de siempre: cambiarla y volverla a
  // cambiar un segundo después es peor que esperar.
  const en = locale === "en";
  const workspace = user ? accountWorkspace(profile?.role, en) : null;
  const workTabs: Tab[] = workspace ? [
    { href: workspace.home, label: workspace.role === "kitchen" ? (en ? "Kitchen" : "Obrador") : workspace.role === "driver" ? (en ? "Deliveries" : "Entregas") : (en ? "Panel" : "Panel"), icon: workspace.role === "driver" ? "truck" : workspace.role === "kitchen" ? "medialuna" : "home", exact: true },
    ...(workspace.role === "admin" ? [
      { href: "/app/admin?s=whatsapp", label: "WhatsApp", icon: "whatsapp" as IconName, exact: true },
      { href: "/app/obrador", label: en ? "Kitchen" : "Obrador", icon: "medialuna" as IconName, exact: false },
    ] : [{ href: "/app", label: en ? "View store" : "Ver tienda", icon: "store" as IconName, exact: true }]),
    { href: "/app/account", labelKey: "nav.account", icon: "user", exact: false },
  ] : [];
  const tabs = workspace ? workTabs : user && !profile ? [TABS[2]] : loading || user ? TABS : TABS_SIN_SESION;
  const active = "var(--terracotta)";
  const inactive = "var(--text-faint)";

  return (
    <nav
      aria-label={workspace ? (en ? "Work navigation" : "Navegación de trabajo") : (en ? "Store navigation" : "Navegación de la tienda")}
      className={placement === "header" ? "storefront-header-nav" : "portal-nav"}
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
      {tabs.map((tab) => {
        const isActive = tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            prefetch={workspace ? false : undefined}
            aria-current={isActive ? "page" : undefined}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 4,
              padding: workspace ? "6px 8px" : "6px 20px",
              minHeight: 44,
              minWidth: 0,
              flex: workspace ? "1 1 0" : undefined,
              fontSize: 10.5,
              fontWeight: 700,
              letterSpacing: ".02em",
              color: isActive ? active : inactive,
            }}
          >
            <Icon name={tab.icon} size={22} stroke={isActive ? 2.1 : 1.7} />
            {isGuest && tab.href === "/app/account" ? locale === "en" ? "Your details" : "Tus datos" : tab.label ?? t(tab.labelKey!)}
          </Link>
        );
      })}
    </nav>
  );
}

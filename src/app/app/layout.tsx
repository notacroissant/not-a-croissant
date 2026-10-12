"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import AppHeader from "@/components/ui/AppHeader";
import TabBar from "@/components/portal/TabBar";
import InstalarApp from "@/components/portal/InstalarApp";
import PromotionLinkNotice, { PromotionLinkCapture } from "@/components/PromotionLinkNotice";
import { isRouteWithin, loginUrl } from "@/lib/nav";
import "./workspace.css";
import "./storefront.css";

const NO_TABS = ["/app/order", "/app/checkout", "/app/confirm", "/app/pay", "/app/admin", "/app/obrador"];
const PUBLICAS = ["/app", "/app/checkout", "/app/order"];

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const esPublica = PUBLICAS.includes(pathname.replace(/\/+$/, "") || "/app");
  const esCatalogo = pathname.replace(/\/+$/, "") === "/app";
  // Only the catalog renders immediately. Preserve the existing checkout and
  // private-screen guards; SEO changes do not grant access to any account.
  const [seCansoDeEsperar, setSeCansoDeEsperar] = useState(false);
  useEffect(() => {
    if (!esPublica || !loading) return;
    const t = setTimeout(() => setSeCansoDeEsperar(true), 2500);
    return () => clearTimeout(t);
  }, [esPublica, loading]);
  useEffect(() => {
    if (!loading && !user && !esPublica) router.replace(loginUrl(pathname, window.location.search, window.location.hash));
  }, [loading, user, router, pathname, esPublica]);
  const storefront = !["/app/admin", "/app/obrador", "/app/driver", "/app/ayuda"].some(p => pathname.startsWith(p));
  const showTabs = !NO_TABS.some(p => isRouteWithin(pathname, p));
  const puedePintar = esCatalogo || (esPublica ? !loading || seCansoDeEsperar : !loading && !!user);
  return (
    <div className={`portal-shell${pathname.startsWith("/app/obrador") ? " portal-kitchen" : pathname.startsWith("/app/admin") ? " portal-admin" : storefront ? ` portal-storefront${esCatalogo ? " portal-storefront-catalog" : ""}` : ""}`}>
      <PromotionLinkCapture />
      <div className="portal-frame">
        {esCatalogo && <PromotionLinkNotice />}
        {!puedePintar ? <div style={{ flex: 1, display: "grid", placeItems: "center" }}><div className="spinner" /></div> : <>
          {storefront && !esCatalogo && <AppHeader tone="brand" center={showTabs ? <TabBar placement="header" /> : undefined} />}
          <div className="portal-content">{children}</div>
          {showTabs && <InstalarApp />}
          {showTabs && <TabBar />}
        </>}
      </div>
    </div>
  );
}

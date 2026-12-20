"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { clearFunnelSession, pauseFunnel, trackFunnel } from "@/lib/funnelClient";

import { isSeoPage } from "@/lib/seo";
import { useShoppingStep } from "@/lib/shoppingStep";
import { usePrivacy } from "@/lib/privacyClient";

export default function FunnelTracker() {
  const path = usePathname(), { loading, user, profile } = useAuth(), { hasItems } = useCart();
  const role = profile?.role;
  const checkoutStep = useShoppingStep();
  const { allowed } = usePrivacy();
  useEffect(() => {
    const internal = !!role && role !== "customer";
    if (internal) pauseFunnel(true);
    if (!allowed) { clearFunnelSession(); return; }
    const checkout = path === "/app/checkout" || path === "/app/order";
    if (loading || (user && !role) || internal || (!checkout && !isSeoPage(path))) {
      pauseFunnel(internal); return;
    }
    let cancelled = false;
    async function track() {
      try {
        const token = user ? await user.getIdToken() : null;
        if (cancelled || document.visibilityState === "hidden" || (user && !token)) return;
        // Reading a product or the menu with a restored basket is just a visit.
        const stage = checkout && (hasItems || checkoutStep === "payment") ? "checkout"
          : path === "/app" && hasItems ? "cart" : "visit";
        await trackFunnel(stage, token, stage === "checkout" ? checkoutStep : stage);
      } catch { /* No impact on storefront auth or checkout. */ }
    }
    let lastActivity = 0;
    function activity() {
      if (Date.now() - lastActivity < 15_000) return;
      lastActivity = Date.now(); void track();
    }
    void track();
    const visibility = () => { if (document.visibilityState === "visible") void track(); };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pointerdown", activity, { passive: true });
    window.addEventListener("keydown", activity);
    return () => {
      cancelled = true; pauseFunnel();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pointerdown", activity); window.removeEventListener("keydown", activity);
    };
  }, [path, loading, user, role, hasItems, allowed, checkoutStep]);
  return null;
}

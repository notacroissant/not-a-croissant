"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { clearFunnelSession, pauseFunnel, trackFunnel } from "@/lib/funnelClient";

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
    if (loading || (user && !role) || internal || !["/", "/app", "/app/checkout", "/app/order"].includes(path)) {
      pauseFunnel(internal); return;
    }
    let cancelled = false;
    async function track() {
      try {
        const token = user ? await user.getIdToken() : null;
        if (cancelled || document.visibilityState === "hidden" || (user && !token)) return;
        const stage = hasItems || ((path === "/app/checkout" || path === "/app/order") && checkoutStep === "payment") ? (path === "/app/checkout" || path === "/app/order" ? "checkout" : "cart") : "visit";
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

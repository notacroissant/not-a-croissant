"use client";
import { useEffect } from "react";
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/react";
import { useAuth } from "@/context/AuthContext";
import { analyticsConsent, usePrivacy } from "@/lib/privacyClient";

// The SDK script survives unmounts. Check consent again for EVERY event, including
// queued events after withdrawal, and never transmit private/order/token URLs.
export function consentedPageview(event: BeforeSendEvent): BeforeSendEvent | null {
  if (!analyticsConsent()) return null;
  try {
    const url = new URL(event.url);
    if (sessionStorage.getItem("nac_funnel_internal") || !["/", "/app", "/app/checkout", "/app/order", "/privacy", "/terms", "/refunds", "/sms"].includes(url.pathname)) return null;
    url.search = ""; url.hash = "";
    return { ...event, url: url.toString() };
  } catch { return null; }
}
export default function OptionalAnalytics() {
  const { allowed } = usePrivacy(), { loading, user, profile } = useAuth();
  const eligible = !loading && (!user || profile?.role === "customer");
  useEffect(() => {
    if (!eligible) window.va?.("beforeSend", () => null);
    else window.va?.("beforeSend", consentedPageview);
  }, [eligible]);
  return allowed && eligible ? <Analytics beforeSend={consentedPageview} /> : null;
}

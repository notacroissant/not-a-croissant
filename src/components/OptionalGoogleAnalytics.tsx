"use client";
import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { googleAnalyticsConsent, PRIVACY_EVENT, usePrivacy } from "@/lib/privacyClient";
import { GOOGLE_ANALYTICS_ENABLED, GOOGLE_ANALYTICS_ID, googlePublicPage, googlePublicReferrer } from "@/lib/googleAnalytics";

type GoogleWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  "ga-disable-G-T7WGQJMNQH"?: boolean;
};
const google = () => window as GoogleWindow;
const denied = { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
let ready = false, configured = false, loadingTag = false, active = false;
let lastPage: string | null = null;
let reconcileCurrent: (() => void) | undefined;

function disable(resetPage = true) {
  const w = google();
  w["ga-disable-G-T7WGQJMNQH"] = true;
  if (active) w.gtag?.("consent", "update", denied);
  active = false;
  if (resetPage) lastPage = null;
}
function loadTag() {
  if (ready || loadingTag) return;
  const w = google();
  const layer = w.dataLayer ||= [];
  if (!w.gtag) {
    // The Google tag command queue expects the original arguments object.
    // eslint-disable-next-line prefer-rest-params
    w.gtag = function () { layer.push(arguments); };
    w.gtag("consent", "default", denied);
  }
  loadingTag = true;
  const script = document.createElement("script");
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + GOOGLE_ANALYTICS_ID;
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.onload = () => { ready = true; loadingTag = false; reconcileCurrent?.(); };
  script.onerror = () => { loadingTag = false; script.remove(); };
  document.head.appendChild(script);
}

export default function OptionalGoogleAnalytics() {
  const path = usePathname();
  const { loading, user, profile } = useAuth();
  const { googleAllowed } = usePrivacy();
  const eligible = !loading && (!user || profile?.role === "customer");
  useLayoutEffect(() => {
    if (!GOOGLE_ANALYTICS_ENABLED) return;
    function reconcile() {
      const page = googlePublicPage(location.href);
      let internal = true;
      try { internal = !!sessionStorage.getItem("nac_funnel_internal"); } catch { /* fail closed */ }
      if (!eligible || internal || !googleAllowed || !googleAnalyticsConsent() || !page || new URL(page.page_location).pathname !== path) {
        disable(); return;
      }
      if (!ready) { disable(false); loadTag(); return; }
      const w = google();
      if (!w.gtag) { disable(); return; }
      if (!configured) w.gtag("js", new Date());
      w["ga-disable-G-T7WGQJMNQH"] = false;
      if (!active) w.gtag("consent", "update", { ...denied, analytics_storage: "granted" });
      active = true;
      const params = { ...page, page_referrer: googlePublicReferrer(document.referrer), send_page_view: false,
        allow_google_signals: false, allow_ad_personalization_signals: false, cookie_expires: 15552000, cookie_update: false };
      w.gtag("config", GOOGLE_ANALYTICS_ID, { ...params, ...(configured ? { update: true } : {}) });
      configured = true;
      if (lastPage !== page.page_location) {
        w.gtag("event", "page_view", { ...page, page_referrer: params.page_referrer, send_to: GOOGLE_ANALYTICS_ID });
        lastPage = page.page_location;
      }
    }
    reconcileCurrent = reconcile;
    reconcile();
    window.addEventListener(PRIVACY_EVENT, reconcile);
    window.addEventListener("storage", reconcile);
    window.addEventListener("focus", reconcile);
    window.addEventListener("pageshow", reconcile);
    window.addEventListener("popstate", reconcile);
    return () => {
      reconcileCurrent = undefined;
      window.removeEventListener(PRIVACY_EVENT, reconcile);
      window.removeEventListener("storage", reconcile);
      window.removeEventListener("focus", reconcile);
      window.removeEventListener("pageshow", reconcile);
      window.removeEventListener("popstate", reconcile);
      disable(false);
    };
  }, [path, eligible, googleAllowed]);
  return null;
}

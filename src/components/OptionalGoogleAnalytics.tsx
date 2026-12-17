"use client";
import { useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { googleAnalyticsConsent, PRIVACY_EVENT, usePrivacy } from "@/lib/privacyClient";
import { GOOGLE_ANALYTICS_ENABLED, GOOGLE_ANALYTICS_ID, googlePublicPage, googlePublicReferrer } from "@/lib/googleAnalytics";

type TagWindow = Window & {
  dataLayer?: unknown[];
  [key: `ga-disable-${string}`]: boolean;
};
type Page = NonNullable<ReturnType<typeof googlePublicPage>>;

// A disposable, empty same-origin document keeps the tag separate from app
// history, private links and forms. Reuse it across public SPA transitions so
// the tag can batch views. Discard pending events when permission ends.
function storefrontMeasurement() {
  let path = "";
  let frame: HTMLIFrameElement | null = null;
  let send: ((page: Page) => void) | null = null;
  let lastPage = "";

  function stop() {
    const child = frame?.contentWindow as TagWindow | null;
    if (child) child[`ga-disable-${GOOGLE_ANALYTICS_ID}`] = true;
    frame?.remove();
    frame = null;
    send = null;
    lastPage = "";
  }
  function allowedPage() {
    try {
      if (path !== location.pathname || !googleAnalyticsConsent() || sessionStorage.getItem("nac_funnel_internal")) return null;
      return googlePublicPage(location.href);
    } catch { return null; }
  }
  function loadTag() {
    const current = document.createElement("iframe");
    current.hidden = true;
    current.title = "Google Analytics";
    current.referrerPolicy = "no-referrer";
    current.src = "/page-measurement.html";
    frame = current;
    current.addEventListener("load", () => {
      if (frame !== current || !allowedPage()) return;
      const child = current.contentWindow as TagWindow | null;
      const doc = current.contentDocument;
      if (!child || !doc?.head || doc.location.href !== current.src) return;
      const queue = child.dataLayer = [] as unknown[];
      function gtag(..._args: unknown[]) {
        // Google tag commands use arguments objects.
        // eslint-disable-next-line prefer-rest-params
        queue.push(arguments);
      }
      gtag("consent", "default", {
        analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
      });
      const script = doc.createElement("script");
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + GOOGLE_ANALYTICS_ID;
      script.async = true;
      script.referrerPolicy = "no-referrer";
      script.onload = () => {
        if (frame !== current || !allowedPage()) return;
        let referrer = googlePublicReferrer(document.referrer);
        gtag("js", new Date());
        send = page => {
          const fields = { ...page, page_referrer: referrer };
          gtag("config", GOOGLE_ANALYTICS_ID, {
            ...fields, send_page_view: false, allow_google_signals: false,
            allow_ad_personalization_signals: false, cookie_expires: 15552000, cookie_update: false,
            ...(lastPage ? { update: true } : {}),
          });
          gtag("event", "page_view", { ...fields, send_to: GOOGLE_ANALYTICS_ID });
          referrer = page.page_location;
        };
        reconcile();
      };
      doc.head.appendChild(script);
    }, { once: true });
    document.body.appendChild(current);
  }
  function reconcile() {
    const page = allowedPage();
    if (!page) { stop(); return; }
    if (document.visibilityState !== "visible") return;
    if (!frame) { loadTag(); return; }
    if (send && lastPage !== page.page_location) {
      send(page);
      lastPage = page.page_location;
    }
  }
  const events = [PRIVACY_EVENT, "storage", "focus", "pageshow", "popstate"];
  for (const event of events) window.addEventListener(event, reconcile);
  window.addEventListener("pagehide", stop);
  document.addEventListener("visibilitychange", reconcile);
  return {
    visit(next: string) { path = next; reconcile(); },
    dispose() {
      for (const event of events) window.removeEventListener(event, reconcile);
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", reconcile);
      stop();
    },
  };
}

export default function OptionalGoogleAnalytics() {
  const path = usePathname();
  const { loading, user, profile } = useAuth();
  const { googleAllowed } = usePrivacy();
  const measurement = useRef<ReturnType<typeof storefrontMeasurement> | null>(null);
  const eligible = !loading && (!user || (profile?.uid === user.uid && profile?.role === "customer"));
  useLayoutEffect(() => {
    if (!GOOGLE_ANALYTICS_ENABLED || !googleAllowed || !eligible) return;
    measurement.current = storefrontMeasurement();
    return () => { measurement.current?.dispose(); measurement.current = null; };
  }, [eligible, googleAllowed]);
  useLayoutEffect(() => { measurement.current?.visit(path); }, [path, eligible, googleAllowed]);
  return null;
}

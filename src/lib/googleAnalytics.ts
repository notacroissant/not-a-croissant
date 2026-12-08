// Release gate: set only after GA4 stream settings and network/privacy QA pass.
export const GOOGLE_ANALYTICS_ID = "G-T7WGQJMNQH";
export const GOOGLE_ANALYTICS_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ENABLED === "true";
export const GOOGLE_ANALYTICS_ORIGIN = "https://www.notacroissant.com";
const pages: Record<string, string> = {
  "/": "Home", "/app": "Shop", "/medialunas": "Medialunas", "/catering": "Catering",
  "/products/clasicas-fresh": "Classic medialunas", "/products/clasicas-frozen": "Frozen medialunas",
  "/products/rellenas-dulce-de-leche": "Dulce de leche medialunas",
  "/products/rellenas-jamon-queso": "Ham and cheese medialunas",
  "/products/rellenas-crema-pastelera": "Pastry cream medialunas",
};
export function googlePublicPage(href: string) {
  try {
    const url = new URL(href);
    if (url.origin !== GOOGLE_ANALYTICS_ORIGIN || !Object.hasOwn(pages, url.pathname)) return null;
    return { page_location: GOOGLE_ANALYTICS_ORIGIN + url.pathname, page_title: pages[url.pathname] };
  } catch { return null; }
}
export function googlePublicReferrer(referrer: string) {
  try {
    const url = new URL(referrer);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.origin + "/";
  } catch { return ""; }
}

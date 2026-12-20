// Set only on the production build. The hostname is checked separately on every visit.
export const GOOGLE_ANALYTICS_ID = "G-T7WGQJMNQH";
export const GOOGLE_ANALYTICS_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ENABLED === "true";
export const GOOGLE_ANALYTICS_ORIGIN = "https://www.notacroissant.com";
const pages: Record<string, string> = {
  "/": "Home", "/app": "Shop", "/medialunas": "Medialunas", "/catering": "Catering",
  "/bake-at-home": "Frozen medialunas baking guide",
  "/products/cf": "Classic medialunas", "/products/cz": "Frozen medialunas",
  "/products/dl": "Dulce de leche medialunas",
  "/products/jq": "Ham and cheese medialunas",
  "/products/cp": "Pastry cream medialunas",
};
export function googlePublicPage(href: string) {
  try {
    const url = new URL(href);
    if (url.origin !== GOOGLE_ANALYTICS_ORIGIN || url.protocol !== "https:" || !Object.hasOwn(pages, url.pathname)) return null;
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

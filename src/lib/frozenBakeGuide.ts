import type { Locale } from "./i18n";
import type { OrderItem } from "./types";

/** Stable catalog ID of NOT's unfilled classic frozen medialunas. */
export const FROZEN_CLASSIC_PRODUCT_ID = "cz";

/** Match by catalog identity, never by user-editable product name. */
export function orderHasFrozenClassics(items: ReadonlyArray<Pick<OrderItem, "productId">> | null | undefined): boolean {
  return !!items?.some(item => item?.productId === FROZEN_CLASSIC_PRODUCT_ID);
}

/** Public, non-expiring customer guide; not an order/private-token link. */
export const BAKE_AT_HOME_URL = "https://www.notacroissant.com/bake-at-home";

export function frozenBakeGuideEmailSection(locale: Locale = "es"): string {
  const en = locale === "en";
  const url = BAKE_AT_HOME_URL + (en ? "?lang=en" : "?lang=es");
  return `
    <div style="margin:22px 0 4px;padding:18px;background:#f6ddbe;border-radius:10px;color:#490000">
      <p style="margin:0 0 8px;font-size:16px;font-weight:800">${en ? "Your frozen medialunas: bake at home" : "Tus medialunas congeladas: hornéalas en casa"}</p>
      <p style="margin:0 0 13px">${en
        ? "Your classic medialunas come frozen and vacuum-sealed. Keep them frozen until you are ready to start. Open the bag, remove the frozen pieces and proof them on a tray — never in the sealed bag."
        : "Tus medialunas clásicas llegan congeladas y envasadas al vacío. Consérvalas congeladas hasta que vayas a empezar. Abre la bolsa, saca las piezas congeladas y déjalas leudar en una bandeja, nunca dentro del envase cerrado."}</p>
      <a href="${url}" style="display:inline-block;background:#490000;color:#f6ddbe;text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:6px">${en ? "See the Bake at Home guide" : "Ver la guía Bake at Home"}</a>
      <p style="margin:10px 0 0;font-size:12px">${url}</p>
    </div>`;
}

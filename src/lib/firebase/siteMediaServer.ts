import "server-only";
import { cache } from "react";
import { adminDb } from "./admin";
import { deliverySchedule } from "../serviceSchedule";
import { coverageConfig } from "../deliveryArea";

// Share the store read within a render. Never forward the raw document to a page.
const readStore = cache(async () => (await adminDb().doc("config/store").get()).data() ?? {});

export const getPublicDelivery = cache(async () => {
  try {
    const config = await readStore();
    const { deliveryDays, deliveryWindowStart, deliveryWindowEnd } = deliverySchedule(config);
    return { ...coverageConfig(config), deliveryDays, deliveryWindowStart, deliveryWindowEnd };
  } catch {
    return null;
  }
});

/** Landing-page media, editable from the admin ("🖼️ Fotos de la página"). */
export interface SiteMedia {
  heroUrl: string;
  storyUrl: string;
  processUrl: string;
  gallery: string[];
}

const DEFAULTS: SiteMedia = {
  heroUrl: "https://www.notacroissant.com/hero.jpg",
  storyUrl: "https://www.notacroissant.com/detail.jpg",
  processUrl: "https://www.notacroissant.com/process.JPEG",
  gallery: [],
};

/**
 * Read the landing media from config/store, falling back to the original
 * hardcoded images. Never throws (the landing must render even with no
 * admin credentials, e.g. during a local build).
 */
export async function getSiteMedia(): Promise<SiteMedia> {
  try {
    const d = await readStore();
    const str = (v: unknown, fb: string) => (typeof v === "string" && v.trim() ? v.trim() : fb);
    return {
      heroUrl: str(d.heroUrl, DEFAULTS.heroUrl),
      storyUrl: str(d.storyUrl, DEFAULTS.storyUrl),
      processUrl: str(d.processUrl, DEFAULTS.processUrl),
      gallery: Array.isArray(d.gallery)
        ? (d.gallery as unknown[]).filter((x): x is string => typeof x === "string" && !!x).slice(0, 8)
        : [],
    };
  } catch {
    return DEFAULTS;
  }
}

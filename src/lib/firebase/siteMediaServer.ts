import "server-only";
import { adminDb } from "./admin";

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
    const d = (await adminDb().doc("config/store").get()).data() ?? {};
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

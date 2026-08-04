/**
 * Which image URLs next/image is allowed to optimize.
 *
 * This list MUST stay in step with `images.remotePatterns` in next.config.mjs:
 * next/image answers an unlisted host with a 400, so a photo the owner pasted
 * from somewhere else would come back broken instead of merely unoptimized.
 * Callers use this to fall back to a plain <img> — a photo that loads heavy
 * beats a photo that doesn't load.
 */
export const OPTIMIZABLE_HOSTS = ["firebasestorage.googleapis.com", "www.notacroissant.com"];

export function canOptimize(url: string): boolean {
  const u = (url ?? "").trim();
  if (!u) return false;
  // Same-origin paths are always fine — no host to allow.
  if (u.startsWith("/") && !u.startsWith("//")) return true;
  try {
    return OPTIMIZABLE_HOSTS.includes(new URL(u).hostname);
  } catch {
    return false;
  }
}

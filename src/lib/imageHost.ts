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

/**
 * El bucket de la tienda, tal como lo ve el navegador.
 *
 * `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` es pública a propósito (la usa el SDK
 * del cliente), así que se puede leer también desde el servidor.
 */
function bucketDeCasa(): string {
  return (process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "").trim();
}

/**
 * ¿Este enlace apunta a una imagen subida a NUESTRO Storage?
 *
 * No basta con que el host sea de Google: `firebasestorage.googleapis.com` sirve
 * los buckets de todos los proyectos del mundo, así que un enlace a un bucket
 * ajeno pasaba la comprobación de host sin ser nuestro. El bucket va en la ruta
 * (`/v0/b/<bucket>/o/...`), y es lo que hay que mirar.
 */
export function esImagenDeCasa(url: string): boolean {
  const u = (url ?? "").trim();
  if (!u) return false;
  if (u.startsWith("/") && !u.startsWith("//")) return true; // nuestra propia ruta
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname;
  if (host === "www.notacroissant.com") return true;

  const bucket = bucketDeCasa();
  // Sin bucket configurado no se puede comprobar de quién es: se acepta el host
  // de Firebase a secas, que es como estaba antes de esto.
  if (!bucket) return host === "firebasestorage.googleapis.com";

  // Las dos formas en las que Firebase sirve un objeto.
  if (host === "firebasestorage.googleapis.com") return parsed.pathname.startsWith(`/v0/b/${bucket}/o/`);
  if (host === "storage.googleapis.com") return parsed.pathname.startsWith(`/${bucket}/`);
  if (host === `${bucket}.storage.googleapis.com`) return true;
  return false;
}

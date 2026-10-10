/**
 * A dónde se puede mandar a alguien después de entrar. SÓLO rutas de esta app.
 *
 * `next` sale de la URL, o sea de quien haya escrito el enlace. Sin este filtro,
 * `/login?next=//evil.example` era phishing con notacroissant.com en la barra de
 * direcciones: el navegador se iba del dominio de verdad, y la víctima veía
 * nuestro enlace y la pantalla de otro.
 *
 * Se exige barra inicial (eso ya descarta `javascript:` y cualquier URL con
 * esquema) y se rechaza:
 *  - `//host` y `/\host`, que son URLs absolutas sin esquema — varios
 *    navegadores tratan la barra invertida igual que la normal;
 *  - caracteres de control, que en algunos navegadores parten la URL en dos.
 */
export function safeNext(raw: string | null | undefined, fallback = "/app"): string {
  if (typeof raw !== "string" || !raw.startsWith("/")) return fallback;
  if (raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  // Sin regex, para no meter bytes de control literales en el fuente.
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return fallback;
  }
  return raw;
}

/** Preserve the whole in-app destination through authentication. */
export function loginUrl(pathname: string, search = "", hash = ""): string {
  return `/login?next=${encodeURIComponent(safeNext(`${pathname}${search}${hash}`))}`;
}

/** Match a route or a child segment, never a similarly named sibling. */
export function isRouteWithin(pathname: string, route: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === route || path.startsWith(`${route}/`);
}

import { NextResponse } from "next/server";
import { adminDb, verifyStaff } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { LOCALES, type Locale, type MessageKey } from "@/lib/i18n";
import {
  applyEdits,
  cleanOverrides,
  isEditableKey,
  TEXT_GROUPS,
  validateOverride,
  type TextEdit,
  type TextOverrides,
} from "@/lib/i18n/siteText";
import { TEXTS_DOC } from "@/lib/i18n/textsServer";

export const runtime = "nodejs";

/**
 * Los textos de la página, editables desde el panel.
 *
 * Se guardan SÓLO los cambios: el código sigue siendo la fuente de la verdad y
 * este documento es un diff. Ver src/lib/i18n/siteText.ts para el porqué.
 *
 * Permiso: administrador y editor, igual que /api/admin/config — "los editores
 * son dueños del aspecto del sitio", y la voz del sitio es aspecto. El día que
 * entren los textos legales, ésos se reservan al administrador; para eso está
 * `ADMIN_ONLY_PREFIXES` aquí abajo, hoy vacío.
 */

/** Familias que, dentro de las editables, sólo puede tocar el administrador. */
const ADMIN_ONLY_PREFIXES: string[] = [];

function prefixOf(key: string): string {
  return key.slice(0, key.indexOf("."));
}

function groupLabel(prefix: string): string {
  return TEXT_GROUPS.find((g) => g.prefix === prefix)?.label ?? prefix;
}

async function readOverrides(): Promise<TextOverrides> {
  const snap = await adminDb().doc(TEXTS_DOC).get();
  return cleanOverrides(snap.data()?.values);
}

/** Lo que hay cambiado hoy, para que el panel sepa qué enseñar como editado. */
export async function GET(req: Request) {
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin", "editor"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  return NextResponse.json({ overrides: await readOverrides() });
}

/**
 * Guarda un lote de cambios.
 *
 * Body: `{ changes: { "<clave>": { es?: string, en?: string } } }`.
 * Un texto vacío BORRA el cambio y devuelve el original — es la única forma de
 * deshacer, y por eso no hay manera de dejar un texto en blanco en la página.
 */
export async function POST(req: Request) {
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin", "editor"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const { decoded, role } = staff;

  let body: { changes?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const changes = body.changes;
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
    return NextResponse.json({ error: "No llegó ningún cambio." }, { status: 400 });
  }

  // Se valida TODO antes de escribir NADA: media tanda guardada y media
  // rechazada es peor que un error, porque nadie sabría qué quedó.
  const edits: TextEdit[] = [];
  for (const [key, byLocale] of Object.entries(changes as Record<string, unknown>)) {
    if (!isEditableKey(key)) {
      return NextResponse.json({ error: `“${key}” no es un texto que se pueda editar desde aquí.` }, { status: 400 });
    }
    if (role !== "admin" && ADMIN_ONLY_PREFIXES.includes(prefixOf(key))) {
      return NextResponse.json(
        { error: `Los textos de ${groupLabel(prefixOf(key))} sólo los cambia el administrador.` },
        { status: 403 }
      );
    }
    if (!byLocale || typeof byLocale !== "object") {
      return NextResponse.json({ error: `El cambio de “${key}” no tiene forma de texto.` }, { status: 400 });
    }
    for (const [locale, value] of Object.entries(byLocale as Record<string, unknown>)) {
      if (typeof value !== "string") {
        return NextResponse.json({ error: `El cambio de “${key}” en ${locale} no es texto.` }, { status: 400 });
      }
      const problema = validateOverride(key, locale, value);
      if (problema) return NextResponse.json({ error: problema }, { status: 400 });
      edits.push({ key, locale: locale as Locale, text: value.trim() });
    }
  }
  if (!edits.length) return NextResponse.json({ error: "No llegó ningún cambio." }, { status: 400 });

  // Se lee, se arma el mapa entero en memoria y se escribe de una.
  //
  // Nada de rutas con punto (`update({"values.landing.hero.title": …})`):
  // Firestore leería cada punto de la CLAVE como un nivel más de anidamiento, y
  // "landing.hero.title" acabaría siendo tres mapas en vez de una entrada. El
  // documento son unos pocos KB, así que reescribirlo entero sale gratis y es
  // demostrablemente correcto.
  const ref = adminDb().doc(TEXTS_DOC);
  const { values, changed: cambiados, restored: restaurados } = applyEdits(await readOverrides(), edits);

  if (!cambiados && !restaurados) return NextResponse.json({ ok: true, cambiados: 0, restaurados: 0 });

  // `merge: false` a propósito: `values` YA es el mapa completo que debe quedar,
  // y con merge una entrada borrada volvería a aparecer desde la copia vieja.
  await ref.set({ values, updatedAt: Date.now(), updatedBy: decoded.uid });

  const secciones = [...new Set(edits.map((e) => groupLabel(prefixOf(e.key))))];
  const partes = [
    cambiados ? `${cambiados} ${cambiados === 1 ? "texto cambiado" : "textos cambiados"}` : "",
    restaurados ? `${restaurados} ${restaurados === 1 ? "devuelto al original" : "devueltos al original"}` : "",
  ].filter(Boolean);
  await auditLog({
    action: "texts.save",
    actor: actorFrom(decoded),
    summary: `Editó los textos de la página: ${partes.join(" y ")} en ${secciones.join(", ")}`,
    meta: {
      secciones,
      cambiados,
      restaurados,
      // Qué claves y en qué idioma, sin el texto entero: el registro es para
      // saber quién tocó qué, no para guardar una copia de la página.
      claves: edits.map((e) => `${e.key} · ${e.locale}`).slice(0, 40),
    },
    // Cambiar lo que dice la página en público merece una segunda mirada.
    flagged: true,
  });

  return NextResponse.json({ ok: true, cambiados, restaurados });
}

/** Devuelve la página entera a los textos del código. */
export async function DELETE(req: Request) {
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin", "editor"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const { decoded } = staff;

  const previos = await readOverrides();
  const cuantos = Object.values(previos).reduce(
    (a, byLocale) => a + LOCALES.filter((l) => byLocale?.[l]).length,
    0
  );
  await adminDb().doc(TEXTS_DOC).set({ values: {}, updatedAt: Date.now(), updatedBy: decoded.uid });

  await auditLog({
    action: "texts.reset",
    actor: actorFrom(decoded),
    summary: `Devolvió la página a sus textos originales (${cuantos} ${cuantos === 1 ? "texto" : "textos"})`,
    meta: { cuantos },
    flagged: true,
  });
  return NextResponse.json({ ok: true, restaurados: cuantos });
}

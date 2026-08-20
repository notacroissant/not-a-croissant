import "server-only";
import { adminDb } from "../firebase/admin";
import { cleanOverrides, type SiteTextData, type TextOverrides } from "./siteText";
import type { Locale } from "./index";

/** Dónde viven los textos cambiados desde el panel. */
export const TEXTS_DOC = "config/texts";

/**
 * Los textos cambiados, leídos desde el servidor.
 *
 * Calcado de `getSiteMedia` en ../firebase/siteMediaServer.ts, y por el mismo
 * motivo: NUNCA lanza. La portada tiene que renderizar aunque no haya
 * credenciales de Firebase — el `npm run build` corre sin ellas, y un fallo de
 * red no puede ser una página en blanco. Si algo va mal, no hay cambios y sale
 * el texto del código, que siempre está.
 */
export async function getTextOverrides(): Promise<TextOverrides> {
  try {
    const snap = await adminDb().doc(TEXTS_DOC).get();
    return cleanOverrides(snap.data()?.values);
  } catch {
    return {};
  }
}

/**
 * Lo que una página de servidor resuelve una vez y baja como prop a sus
 * componentes cliente, donde antes iba `locale`.
 *
 * Devuelve DATO, no el traductor: por la frontera servidor→cliente no cruzan
 * funciones. Quien lo recibe lo ata con `bindText`. Ver siteText.ts.
 */
export async function siteTextData(locale: Locale): Promise<SiteTextData> {
  return { locale, overrides: await getTextOverrides() };
}

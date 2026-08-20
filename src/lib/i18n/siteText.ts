import { es } from "./messages/es";
import { en } from "./messages/en";
import { DEFAULT_LOCALE, interpolate, LOCALES, type Locale, type MessageKey } from "./index";

/**
 * LOS TEXTOS DE LA PÁGINA, EDITABLES DESDE EL PANEL.
 *
 * La regla que sostiene todo lo demás: en Firestore se guardan SÓLO los cambios,
 * nunca el catálogo entero. El código sigue siendo la fuente de la verdad y la
 * base de datos guarda un diff.
 *
 * De ahí salen gratis tres cosas: publicar textos nuevos desde el repo sigue
 * funcionando (no hay una copia vieja pisándolos), borrar el documento devuelve
 * la página original, y el documento se queda en unos pocos KB en vez de las
 * 1.002 cadenas que se desincronizarían el primer día.
 */

/** Qué familias de textos se pueden editar. Ampliar el alcance es esta lista. */
export const EDITABLE_PREFIXES = ["landing", "faq", "store", "preorder", "newsletter"] as const;

/**
 * Fuera quedan a propósito el checkout, la cuenta, los pagos, el login y el
 * panel del repartidor: sus palabras están atadas a la lógica ("pendiente de
 * verificar comprobante") y dejarlas vagas desde el móvil confunde una compra
 * real. Los legales tampoco entran todavía; cuando entren, van con permiso de
 * administrador y no de editor.
 */

/** Los grupos tal y como se enseñan en el panel, en el orden de la página. */
export const TEXT_GROUPS: { prefix: (typeof EDITABLE_PREFIXES)[number]; label: string; hint: string }[] = [
  { prefix: "landing", label: "Portada", hint: "Lo que se lee al entrar: titulares, la historia, el proceso y el pie." },
  { prefix: "faq", label: "Preguntas frecuentes", hint: "Las preguntas y respuestas del final de la portada." },
  { prefix: "preorder", label: "Formulario de pre-order", hint: "Las etiquetas y los avisos del formulario de pedido." },
  { prefix: "store", label: "Tienda", hint: "La tienda donde el cliente arma el pedido y paga." },
  { prefix: "newsletter", label: "Newsletter", hint: "El bloque para dejar el email." },
];

/** Qué se guarda: por clave, el texto cambiado en uno o en los dos idiomas. */
export type TextOverrides = Partial<Record<MessageKey, Partial<Record<Locale, string>>>>;

/** Tope por texto. El más largo del alcance tiene 277 caracteres. */
export const MAX_TEXT_LEN = 600;

function prefixOf(key: string): string {
  return key.slice(0, key.indexOf("."));
}

/** ¿Es una clave que el panel puede tocar? También descarta las inventadas. */
export function isEditableKey(key: string): key is MessageKey {
  return (
    Object.prototype.hasOwnProperty.call(es, key) &&
    (EDITABLE_PREFIXES as readonly string[]).includes(prefixOf(key))
  );
}

/**
 * Las claves editables en el orden en que están escritas en el diccionario, que
 * es el orden en que aparecen en la página. Por eso la lista del panel se lee
 * como se lee el sitio, y no hace falta inventarle un nombre a cada texto.
 */
export const EDITABLE_KEYS: MessageKey[] = (Object.keys(es) as MessageKey[]).filter(isEditableKey);

/** El texto original, el que está escrito en el código. */
export function defaultText(locale: Locale, key: MessageKey): string {
  const dict = locale === "en" ? en : es;
  return (dict[key] ?? es[key] ?? key) as string;
}

/**
 * Las `{variables}` que un texto tiene que conservar sí o sí.
 *
 * Es la única edición que de verdad rompe algo: si "Quedan {n} docenas" pierde
 * el {n}, la frase deja de decir cuántas quedan y no hay forma de que el lector
 * lo note desde el panel.
 */
export function requiredVars(key: MessageKey): string[] {
  const found = String(es[key] ?? "").match(/\{[a-zA-Z][a-zA-Z0-9]*\}/g) ?? [];
  return [...new Set(found)];
}

/**
 * Revisa un cambio antes de guardarlo. Devuelve el motivo en español —el que se
 * le enseña a quien está editando— o null si está bien.
 */
export function validateOverride(key: string, locale: string, value: string): string | null {
  if (!isEditableKey(key)) return `“${key}” no es un texto que se pueda editar desde aquí.`;
  if (!(LOCALES as string[]).includes(locale)) return `“${locale}” no es un idioma de la página.`;
  const text = value.trim();
  if (!text) return null; // vacío = volver al original, no es un error
  if (text.length > MAX_TEXT_LEN) {
    return `Ese texto tiene ${text.length} caracteres y el máximo son ${MAX_TEXT_LEN}.`;
  }
  const faltan = requiredVars(key).filter((v) => !text.includes(v));
  if (faltan.length) {
    return `Falta ${faltan.join(" y ")} en el texto. ${faltan.length === 1 ? "Esa parte la rellena la página" : "Esas partes las rellena la página"} con el dato real, así que tiene que seguir ahí.`;
  }
  return null;
}

/** Deja sólo los cambios utilizables: claves conocidas, idiomas válidos, sin vacíos. */
export function cleanOverrides(raw: unknown): TextOverrides {
  const out: TextOverrides = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, byLocale] of Object.entries(raw as Record<string, unknown>)) {
    if (!isEditableKey(key) || !byLocale || typeof byLocale !== "object") continue;
    for (const locale of LOCALES) {
      const value = (byLocale as Record<string, unknown>)[locale];
      if (typeof value !== "string") continue;
      const text = value.trim().slice(0, MAX_TEXT_LEN);
      // Un texto en blanco NO es un texto: es la forma de volver al original.
      // Sin esto, vaciar un campo dejaría un hueco en la portada.
      if (!text) continue;
      if (requiredVars(key).some((v) => !text.includes(v))) continue;
      (out[key] ??= {})[locale] = text;
    }
  }
  return out;
}

/**
 * EL DATO, y aparte EL TRADUCTOR. La separación no es estética.
 *
 * La portada se renderiza en el servidor y le pasa los textos a sus hijos
 * cliente (Faq, PreorderForm…) como prop. Por esa frontera sólo cruza lo
 * serializable: una función NO pasa —React corta el build con "Functions cannot
 * be passed directly to Client Components"—, un idioma y un mapa de textos sí.
 *
 * Así que el servidor manda `SiteTextData` (puro dato) y cada componente lo ata
 * con `bindText`. El resultado es el mismo traductor a los dos lados, y el HTML
 * ya sale con el texto bueno: sin parpadeo y sin desajuste de hidratación.
 */
export interface SiteTextData {
  locale: Locale;
  overrides: TextOverrides;
}

/** El traductor, ya atado a su idioma y a los textos cambiados. */
export interface SiteText extends SiteTextData {
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

/**
 * La cadena completa: texto cambiado → texto del código en ese idioma →
 * español → la clave. Nunca deja la pantalla en blanco.
 */
export function makeSiteText(locale: Locale, overrides: TextOverrides): SiteText {
  const loc = (LOCALES as string[]).includes(locale) ? locale : DEFAULT_LOCALE;
  return {
    locale: loc,
    overrides,
    t: (key, vars) => interpolate(overrides[key]?.[loc] ?? defaultText(loc, key), vars),
  };
}

/** Un cambio ya validado, listo para aplicarse. */
export interface TextEdit {
  key: MessageKey;
  locale: Locale;
  /** Vacío = borrar el cambio y devolver el texto del código. */
  text: string;
}

/**
 * Aplica una tanda de cambios sobre el mapa guardado y dice qué pasó.
 *
 * Vive aquí y no en la ruta para poder probarlo sin Firebase: es donde se
 * decide que vaciar un campo BORRA la entrada (y no guarda una cadena vacía,
 * que dejaría un hueco en la portada) y que una clave sin ningún idioma se va
 * del documento en vez de quedarse como un mapa vacío.
 */
export function applyEdits(
  values: TextOverrides,
  edits: TextEdit[]
): { values: TextOverrides; changed: number; restored: number } {
  const out: TextOverrides = { ...values };
  let changed = 0;
  let restored = 0;
  for (const { key, locale, text } of edits) {
    const before = out[key]?.[locale];
    if (!text.trim()) {
      if (before === undefined) continue;
      const rest = { ...out[key] };
      delete rest[locale];
      if (Object.keys(rest).length) out[key] = rest;
      else delete out[key];
      restored++;
      continue;
    }
    if (before === text) continue;
    out[key] = { ...out[key], [locale]: text };
    changed++;
  }
  return { values: out, changed, restored };
}

/** Ata el dato que llegó del servidor. Es una función normal, no un hook. */
export function bindText(data: SiteTextData): SiteText {
  return makeSiteText(data.locale, data.overrides);
}

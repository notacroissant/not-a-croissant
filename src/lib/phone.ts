/**
 * Teléfonos: escribirlos, leerlos y llamarlos.
 *
 * Un campo de teléfono a pelo obliga a la persona a decidir cómo se escribe —
 * con guiones, con paréntesis, con el +1, sin nada— y luego cada ficha del
 * panel enseña el número de una forma distinta. Aquí se decide una vez.
 *
 * Lo que NO hace, a propósito: obligar. En el pedido manual el mismo campo
 * acepta "@lacafeteria" en vez de un teléfono, porque muchos pedidos llegan por
 * Instagram y ahí el @ ES el contacto. Formatear eso como número lo destrozaría,
 * así que en cuanto aparece una letra o una arroba el texto se deja en paz.
 */

/** Sólo los dígitos. Es lo que hay que darle a `tel:` y a WhatsApp. */
export function phoneDigits(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\D/g, "");
}

/** ¿Esto parece un teléfono, o es un @usuario / un nombre? */
export function looksLikePhone(raw: string | null | undefined): boolean {
  const s = (raw ?? "").trim();
  if (!s) return false;
  if (/[a-zA-Z@]/.test(s)) return false;
  return phoneDigits(s).length >= 3;
}

/**
 * El número tal como se escribe mientras se teclea: (212) 555-1234.
 *
 * Va formateando a medida que entran los dígitos en vez de esperar al final,
 * porque un número a medio escribir es cuando más fácil es equivocarse de
 * tecla, y los paréntesis y el guion son justo lo que deja ver el error.
 *
 * Un número de fuera de Estados Unidos (con + delante, o más de 11 dígitos) se
 * deja como esté: inventarle un formato americano a un +54 argentino sería
 * enseñarlo mal.
 */
export function formatPhoneInput(raw: string): string {
  if (/[a-zA-Z@]/.test(raw)) return raw; // un @usuario de Instagram, o un nombre
  const conMas = raw.trimStart().startsWith("+");
  const d = phoneDigits(raw);
  if (conMas || d.length > 11) return raw; // internacional: no se toca
  // El 1 de país delante se conserva pero no cuenta para el formato.
  const uno = d.length === 11 && d.startsWith("1");
  const n = uno ? d.slice(1) : d;
  const pre = uno ? "1 " : "";
  if (n.length === 0) return "";
  if (n.length <= 3) return `${pre}${n}`;
  if (n.length <= 6) return `${pre}(${n.slice(0, 3)}) ${n.slice(3)}`;
  return `${pre}(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6, 10)}`;
}

/**
 * El número como se enseña en una ficha ya guardada. Igual que arriba, pero un
 * número incompleto se muestra tal cual en vez de a medio formatear: en una
 * ficha eso se lee como un dato roto, no como algo que se está escribiendo.
 */
export function formatPhoneDisplay(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!looksLikePhone(s)) return s;
  const d = phoneDigits(s);
  if (d.length !== 10 && !(d.length === 11 && d.startsWith("1"))) return s;
  return formatPhoneInput(s);
}

/** El href de "Llamar". Sin espacios ni paréntesis, que algunos teléfonos no digieren. */
export function telHref(raw: string | null | undefined): string | null {
  const d = phoneDigits(raw);
  if (d.length < 7) return null;
  return `tel:${(raw ?? "").trim().startsWith("+") ? "+" : ""}${d}`;
}

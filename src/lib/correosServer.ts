import "server-only";
import { adminDb, adminEmails } from "./firebase/admin";
import { avisosInternos, correosApagados, type CorreoId } from "./correos";

/** Dónde viven los ajustes de correo cambiados desde el panel. */
export const CORREOS_DOC = "config/emails";

/** Cuánto se guarda lo leído antes de volver a preguntar. */
const VIGENCIA_MS = 60_000;

let cache: { hasta: number; doc: Record<string, unknown> } | null = null;

/**
 * Los ajustes de correo, con una cache corta.
 *
 * La cache existe porque esto se consulta en CADA envío, y un pedido dispara
 * dos: uno al cliente y otro al obrador. Un minuto de retraso al apagar un
 * correo no le importa a nadie; una lectura de Firestore por correo enviado, sí.
 *
 * Y NUNCA lanza. Si la lectura falla se devuelve un documento vacío, que
 * significa "nada apagado" — ver `correoApagado` para por qué ese es el fallo
 * correcto y no el contrario.
 */
async function ajustes(): Promise<Record<string, unknown>> {
  const ahora = Date.now();
  if (cache && cache.hasta > ahora) return cache.doc;
  try {
    const snap = await adminDb().doc(CORREOS_DOC).get();
    const doc = (snap.data() ?? {}) as Record<string, unknown>;
    cache = { hasta: ahora + VIGENCIA_MS, doc };
    return doc;
  } catch {
    // Sin cachear el fallo: si Firestore vuelve dentro de un segundo, que se
    // note dentro de un segundo y no dentro de un minuto.
    return {};
  }
}

/** Para las pruebas y para después de guardar: la próxima lectura va a la base. */
export function olvidarAjustesDeCorreo(): void {
  cache = null;
}

/**
 * ¿Está apagado este correo?
 *
 * Si no se puede saber, la respuesta es NO y se manda.
 *
 * Es a propósito, y es la decisión que importa de este archivo. Al revés —
 * callarse cuando hay dudas— un tropiezo de Firestore dejaría sin confirmación
 * a todo el que compre durante ese rato, sin ningún aviso y sin forma de saber
 * después a quién le faltó. De los dos fallos posibles, mandar un correo de más
 * es el que se puede explicar.
 */
export async function correoApagado(id: CorreoId): Promise<boolean> {
  return correosApagados(await ajustes()).includes(id);
}

/**
 * A quién le llegan los avisos internos: nuevo pedido, resumen semanal y los
 * errores del sistema.
 *
 * Con la lista vacía manda a `ADMIN_EMAILS`, que es a donde iban antes de que
 * esto existiera. Así una tienda que nunca abra la pantalla nueva sigue
 * recibiendo sus avisos exactamente igual que ayer.
 *
 * Lo que NUNCA hace es dar acceso: estar en esta lista no convierte a nadie en
 * admin. Ver el comentario de `avisosInternos` en correos.ts.
 */
export async function destinatariosDeAvisos(): Promise<string[]> {
  const propios = avisosInternos(await ajustes());
  return propios.length > 0 ? propios : adminEmails();
}

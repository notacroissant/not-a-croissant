import "server-only";
import { getApps } from "firebase-admin/app";
import { adminDb } from "./firebase/admin";
import { createHash } from "node:crypto";

/**
 * Leer el texto de una imagen con Google Cloud Vision.
 *
 * Sin llave nueva: el token sale de la MISMA cuenta de servicio con la que la
 * aplicación ya habla con Firebase, que Firebase Admin pide con el alcance
 * `cloud-platform` — el que necesita Vision. Lo único que hay que hacer una vez
 * es activar la API de Vision en la consola de Google.
 *
 * La imagen se manda en el cuerpo, en bytes, y no como enlace. Con un enlace,
 * Vision tendría que poder abrirlo por su cuenta, y eso ata la lectura a que el
 * comprobante sea públicamente accesible — justo lo que no queremos de una
 * captura bancaria.
 *
 * Nada de aquí lanza hacia arriba. Si la API está apagada, si falta el permiso
 * o si Google tarda, se devuelve null y quien llama sigue como si no existiera:
 * esto es una ayuda para mirar, y una ayuda que se cae no puede impedir que se
 * guarde un comprobante.
 */

const VISION = "https://vision.googleapis.com/v1/images:annotate";
/** Una captura de teléfono comprimida no llega a esto; más, no es una captura. */
const MAX_BYTES = 6 * 1024 * 1024;
/** Si Google tarda más que esto, se sigue sin leer. Nadie espera por un aviso. */
const TIMEOUT_MS = 12_000;

/** ¿Está encendida la lectura de comprobantes? */
export function lecturaActiva(): boolean {
  return process.env.VISION_OCR !== "off";
}

/** Un token de acceso de la cuenta de servicio que ya usa la aplicación. */
export async function googleVisionToken(): Promise<string | null> {
  try {
    // adminDb() fuerza la inicialización perezosa del SDK; después de eso la
    // app existe y su credencial puede emitir el token.
    adminDb();
    const app = getApps()[0];
    const cred = app?.options?.credential;
    if (!cred?.getAccessToken) return null;
    const { access_token } = await cred.getAccessToken();
    return access_token || null;
  } catch {
    return null;
  }
}

/** Los bytes de la imagen, en base64, o null. */
async function bytes(url: string, expectedSha256?: string | null): Promise<string | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    clearTimeout(t);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_BYTES) return null;
    // Storage keeps a fixed file name. Never read a replacement as the old proof.
    if (expectedSha256 && createHash("sha256").update(buf).digest("hex") !== expectedSha256) return null;
    return buf.toString("base64");
  } catch {
    return null;
  }
}

/**
 * El texto que hay en una imagen, o null si no se pudo leer.
 *
 * `TEXT_DETECTION` y no `DOCUMENT_TEXT_DETECTION`: el primero está pensado para
 * fotos y capturas con poco texto suelto, que es exactamente un comprobante; el
 * segundo, para páginas densas, y en una captura de Zelle es más caro sin leer
 * mejor.
 */
export async function textoDeImagen(url: string, expectedSha256?: string | null): Promise<string | null> {
  if (!lecturaActiva()) return null;

  const [tk, contenido] = await Promise.all([googleVisionToken(), bytes(url, expectedSha256)]);
  if (!tk || !contenido) return null;

  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const res = await fetch(VISION, {
      method: "POST",
      headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: [{ image: { content: contenido }, features: [{ type: "TEXT_DETECTION", maxResults: 1 }] }],
      }),
      signal: ctrl.signal,
    });
    clearTimeout(t);

    if (!res.ok) {
      // El caso normal la primera vez es 403: la API está sin activar. Se deja
      // dicho en el registro del servidor, con el texto de Google, porque es lo
      // que hace falta para saber qué activar — y NO se lanza.
      console.warn("[vision] no se pudo leer la imagen:", res.status, (await res.text()).slice(0, 300));
      return null;
    }

    const data = (await res.json()) as {
      responses?: { fullTextAnnotation?: { text?: string }; textAnnotations?: { description?: string }[] }[];
    };
    const r = data.responses?.[0];
    const texto = r?.fullTextAnnotation?.text || r?.textAnnotations?.[0]?.description || "";
    return texto.trim() || null;
  } catch (e) {
    console.warn("[vision] fallo al leer la imagen:", (e as Error).message);
    return null;
  }
}

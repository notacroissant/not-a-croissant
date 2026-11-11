import "server-only";
import { after } from "next/server";
import { JWT } from "google-auth-library";
import { eventoDeEntrega, idDeEvento, type EventoEntrega } from "./calendario";
import type { ResultadoPrueba } from "./gcalPrueba";
import type { Order } from "./types";

/**
 * Delivery y pickup, en el Google Calendar del obrador.
 *
 * Sin OAuth y sin llave nueva: escribe con la MISMA cuenta de servicio con la
 * que la aplicación ya habla con Firebase. Lo que hay que hacer una vez es
 * compartir el calendario con el email de esa cuenta y darle permiso para hacer
 * cambios — dos clics en la configuración del calendario. Sin eso, esto no
 * escribe nada y lo dice en el registro del servidor.
 *
 * **Nada de aquí puede tumbar un pedido.** Ninguna función lanza hacia arriba:
 * si Google está caído, si falta el permiso o si tarda, se registra y se
 * devuelve false. Un pedido que no se puede crear porque el calendario está
 * lento sería mucho peor que un calendario desactualizado.
 *
 * Todo es idempotente porque el id del evento sale del id del pedido. Repetir
 * una sincronización deja el calendario igual que hacerla una vez, y un pedido
 * movido de fecha mueve SU evento en lugar de dejar dos.
 */

const BASE = "https://www.googleapis.com/calendar/v3/calendars";
/** Si Google tarda más que esto, se sigue sin calendario. Nadie espera por esto. */
const TIMEOUT_MS = 8_000;

/** El calendario donde se escribe. Vacío = la función está apagada. */
export function calendarioId(): string {
  return (process.env.GOOGLE_CALENDAR_ID || "").trim();
}

export function calendarioActivo(): boolean {
  return calendarioId().length > 0;
}

/** El permiso que hace falta para escribir en un calendario. */
const SCOPE = "https://www.googleapis.com/auth/calendar";

/** Los tokens de Google duran una hora; se guarda con un minuto de margen. */
let tokenGuardado: { valor: string; hasta: number } | null = null;

/**
 * Un token CON permiso de Calendar.
 *
 * Antes se reutilizaba el token de firebase-admin, y ese era el fallo: la
 * biblioteca pide siempre los mismos cinco permisos —cloud-platform,
 * firebase.database, firebase.messaging, identitytoolkit y userinfo.email— y
 * ninguno sirve para Calendar. Calendar no es una API de Google Cloud sino de
 * Workspace, así que `cloud-platform`, que suena a que lo abarca todo, no la
 * abarca.
 *
 * El resultado era que el calendario NO PODÍA funcionar por muchos permisos que
 * se le dieran a la cuenta en el calendario: Google rechazaba el token antes de
 * mirar quién era. Y como todo esto está escrito para no tumbar un pedido,
 * fallaba en silencio.
 *
 * Se firma un token propio con la misma clave de la cuenta de servicio, pidiendo
 * el permiso que hace falta y sólo ese.
 */
async function token(): Promise<string | null> {
  if (tokenGuardado && tokenGuardado.hasta > Date.now()) return tokenGuardado.valor;
  const email = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  // La misma clave y el mismo arreglo de los "\n" que en firebase/admin.ts:
  // en Vercel se pega en una línea y llega con las barras escritas.
  const key = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!email || !key) return null;
  try {
    const jwt = new JWT({ email, key, scopes: [SCOPE] });
    const { access_token, expiry_date } = await jwt.authorize();
    if (!access_token) return null;
    tokenGuardado = { valor: access_token, hasta: (expiry_date ?? Date.now() + 3_600_000) - 60_000 };
    return access_token;
  } catch (e) {
    console.warn("[gcal] no se pudo firmar el token de Calendar:", (e as Error).message);
    return null;
  }
}

async function llamar(ruta: string, init: RequestInit): Promise<Response | null> {
  const tk = await token();
  if (!tk) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(`${BASE}/${encodeURIComponent(calendarioId())}${ruta}`, {
      ...init,
      headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
      signal: ctrl.signal,
    });
  } catch (e) {
    console.warn("[gcal] no se pudo hablar con Google:", (e as Error).message);
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** El evento tal como lo quiere Google: de día completo, porque no hay hora. */
function cuerpo(e: EventoEntrega) {
  return {
    id: e.id,
    summary: e.summary,
    colorId: e.colorId,
    // Enviar vacío también limpia la antigua dirección al cambiar a pickup.
    location: e.location,
    description: e.description,
    // `end.date` es EXCLUSIVO en Google: para un evento de un solo día hay que
    // poner el día siguiente. Con la misma fecha en los dos, Google lo rechaza.
    start: { date: e.date },
    end: { date: diaSiguiente(e.date) },
    // Sin invitados y sin avisos: es la agenda del obrador, no una invitación.
    reminders: { useDefault: false },
  };
}

function diaSiguiente(fecha: string): string {
  const [y, m, d] = fecha.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d, 12));
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

/** Crea el evento o lo actualiza si ya estaba. Devuelve si quedó guardado. */
async function guardar(e: EventoEntrega): Promise<boolean> {
  // Se intenta actualizar PRIMERO. Un pedido se toca muchas más veces de las
  // que se crea —fecha, estado, pago—, así que el camino corto es el de
  // actualizar; empezar por crear gastaría una llamada de más casi siempre.
  const upd = await llamar(`/events/${encodeURIComponent(e.id)}`, { method: "PUT", body: JSON.stringify(cuerpo(e)) });
  if (upd?.ok) return true;

  // 404 = no existía. 410 = existía y se borró; Google no deja resucitar por
  // PUT, así que también se crea de nuevo.
  if (upd && (upd.status === 404 || upd.status === 410)) {
    const cre = await llamar("/events", { method: "POST", body: JSON.stringify(cuerpo(e)) });
    if (cre?.ok) return true;
    if (cre) console.warn("[gcal] no se pudo crear el evento:", cre.status, (await cre.text()).slice(0, 300));
    return false;
  }

  if (upd) console.warn("[gcal] no se pudo guardar el evento:", upd.status, (await upd.text()).slice(0, 300));
  return false;
}

/** Borra el evento de un pedido. Que no exista cuenta como éxito. */
async function borrar(id: string): Promise<boolean> {
  const res = await llamar(`/events/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res) return false;
  // 410 = ya estaba borrado; 404 = nunca existió. En los dos casos el
  // calendario ya dice lo que tiene que decir.
  if (res.ok || res.status === 404 || res.status === 410) return true;
  console.warn("[gcal] no se pudo borrar el evento:", res.status, (await res.text()).slice(0, 300));
  return false;
}

/**
 * Deja el calendario diciendo lo que dice este pedido.
 *
 * Una sola función para las tres cosas —crear, mover y borrar— porque desde
 * fuera son la misma: "que el calendario cuadre con esto". Quien la llama no
 * tiene que saber si el pedido ya tenía evento, y por eso se puede llamar
 * después de cualquier cambio sin pensarlo.
 *
 * Un pedido que deja de llevar evento —lo cancelaron o le
 * quitaron la fecha— borra el suyo. Es el caso que se olvida siempre, y el que
 * deja a alguien saliendo a repartir a una dirección que ya no toca.
 */
export async function sincronizarEntrega(order: Order): Promise<boolean> {
  if (!calendarioActivo()) return false;
  try {
    const e = eventoDeEntrega(order);
    return e ? await guardar(e) : await borrar(idDeEvento(order.id));
  } catch (err) {
    console.warn("[gcal] fallo al sincronizar:", (err as Error).message);
    return false;
  }
}

/**
 * Lo mismo, pero sin hacer esperar al cliente.
 *
 * Es como se llama desde las rutas: crear un pedido no puede tardar más porque
 * Google esté lento, y menos aún fallar porque Google falle.
 *
 * VA DENTRO DE `after()`, Y ESO NO ES UN ADORNO. Antes era un `void promesa`
 * suelto, que en un servidor de toda la vida habría bastado. Pero esto corre en
 * funciones serverless: en cuanto se devuelve la respuesta, lo que quede a
 * medias se congela y puede no terminar nunca. O sea que la escritura en el
 * calendario salía a competir con el final de la petición, y a veces perdía —
 * sin error, sin aviso y sin forma de saber a qué pedido le tocó.
 *
 * `after()` le dice a la plataforma que el trabajo cuenta: mantiene la función
 * viva hasta que acaba, sin que el cliente espere por ello.
 */
export function sincronizarEntregaEnSegundoPlano(order: Order): void {
  // El try/catch envuelve también la LLAMADA, no sólo la promesa. Si algo
  // fallara antes de entrar en la función asíncrona —un pedido con una forma
  // inesperada, por ejemplo— el error saldría de forma síncrona y tumbaría la
  // ruta que lo llamó: el pedido no se crearía porque el calendario falló, que
  // es exactamente lo que este archivo entero existe para evitar. Lo encontró
  // una prueba que hace explotar la sincronización.
  try {
    after(async () => {
      try {
        await sincronizarEntrega(order);
      } catch (e) {
        console.warn("[gcal] fallo al sincronizar en segundo plano:", (e as Error).message);
      }
    });
  } catch (e) {
    // `after()` sólo funciona dentro de una petición. Fuera de una —en un test,
    // o en un script— lanza, y eso no puede tumbar a quien llamó: se sincroniza
    // a la antigua y ya.
    console.warn("[gcal] sin after(), se sincroniza sin él:", (e as Error).message);
    try {
      void sincronizarEntrega(order).catch(() => {});
    } catch {
      /* ni así: el calendario nunca tumba un pedido */
    }
  }
}

/** El evento de prueba: siempre el mismo id, para poder quitarlo después. */
const ID_PRUEBA = idDeEvento("prueba");

/**
 * Escribir de verdad en el calendario, para saber si está bien puesto.
 *
 * Escribe un evento y no se conforma con un 200: eso es lo que se estaba
 * probando. Preguntar sólo "¿existe el calendario?" habría dado que sí en el
 * caso más frecuente de todos —el calendario compartido en modo lectura—, que
 * es justo el que hace que las entregas no aparezcan nunca.
 *
 * El evento se QUEDA. Crearlo y borrarlo en la misma llamada daría un "funciona"
 * que hay que creerse; dejándolo, se abre el calendario y se ve. Se quita con
 * `borrarPrueba`, que es el botón de al lado.
 */
export async function probarCalendario(hoy: string): Promise<ResultadoPrueba> {
  if (!calendarioActivo()) return { estado: "sin-configurar" };
  if (!(await token())) return { estado: "sin-credencial" };

  const evento = {
    id: ID_PRUEBA,
    summary: "Prueba — Not a Croissant",
    location: "",
    description: "Evento de prueba para comprobar la conexión con el calendario. Se puede borrar.",
    date: hoy,
  } satisfies EventoEntrega;

  // Igual que al guardar una entrega: primero actualizar, y crear si no estaba.
  // Así probar dos veces seguidas no deja dos eventos.
  const upd = await llamar(`/events/${encodeURIComponent(ID_PRUEBA)}`, { method: "PUT", body: JSON.stringify(cuerpo(evento)) });
  if (upd?.ok) return { estado: "ok" };
  if (upd && (upd.status === 404 || upd.status === 410)) {
    const cre = await llamar("/events", { method: "POST", body: JSON.stringify(cuerpo(evento)) });
    if (cre?.ok) return { estado: "ok" };
    // Aquí el 404 ya NO es "el evento no existía": es el calendario. Se informa
    // del código de la creación, que es el que dice algo.
    if (cre) return { estado: "http", code: cre.status, motivo: await motivoDe(cre) };
    return { estado: "no-llega" };
  }
  if (upd) return { estado: "http", code: upd.status, motivo: await motivoDe(upd) };
  return { estado: "no-llega" };
}

/**
 * El "reason" que Google mete en el cuerpo del error.
 *
 * El código solo no alcanza: un 403 puede ser la API apagada o un permiso que
 * falta en el calendario, y tienen arreglos distintos en sitios distintos. El
 * motivo es lo único que los separa, y va dentro del cuerpo que hasta ahora se
 * tiraba a la basura.
 */
async function motivoDe(res: Response): Promise<string | undefined> {
  try {
    const d = (await res.json()) as {
      error?: { status?: string; errors?: { reason?: string }[] };
    };
    return d.error?.errors?.[0]?.reason || d.error?.status || undefined;
  } catch {
    return undefined;
  }
}

/** Quitar el evento de prueba. Que no esté cuenta como quitado. */
export async function borrarPrueba(): Promise<boolean> {
  if (!calendarioActivo()) return true;
  return borrar(ID_PRUEBA);
}


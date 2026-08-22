import "server-only";
import { getApps } from "firebase-admin/app";
import { adminDb } from "./firebase/admin";
import { eventoDeEntrega, idDeEvento, type EventoEntrega } from "./calendario";
import type { Order } from "./types";

/**
 * Las entregas, en el Google Calendar del obrador.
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

async function token(): Promise<string | null> {
  try {
    adminDb();
    const cred = getApps()[0]?.options?.credential;
    if (!cred?.getAccessToken) return null;
    const { access_token } = await cred.getAccessToken();
    return access_token || null;
  } catch {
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
    location: e.location || undefined,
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
 * Un pedido que deja de llevar evento —lo cancelaron, pasó a retiro, le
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
 * Lo mismo, pero sin esperar.
 *
 * Es como se llama desde las rutas: crear un pedido no puede tardar más porque
 * Google esté lento, y menos aún fallar porque Google falle.
 */
export function sincronizarEntregaEnSegundoPlano(order: Order): void {
  // El try/catch envuelve también la LLAMADA, no sólo la promesa. Si algo
  // fallara antes de entrar en la función asíncrona —un pedido con una forma
  // inesperada, por ejemplo— el error saldría de forma síncrona y tumbaría la
  // ruta que lo llamó: el pedido no se crearía porque el calendario falló, que
  // es exactamente lo que este archivo entero existe para evitar. Lo encontró
  // una prueba que hace explotar la sincronización.
  try {
    void sincronizarEntrega(order).catch(() => {});
  } catch (e) {
    console.warn("[gcal] no se pudo lanzar la sincronización:", (e as Error).message);
  }
}

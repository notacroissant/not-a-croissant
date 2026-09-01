import { NextResponse } from "next/server";
import { verifyStaff } from "@/lib/firebase/admin";
import { borrarPrueba, calendarioId, probarCalendario } from "@/lib/gcal";
import { veredictoDePrueba } from "@/lib/gcalPrueba";

export const runtime = "nodejs";

/**
 * Probar el calendario sin hacer un pedido de verdad.
 *
 * Existe porque el calendario fallaba EN SILENCIO: los avisos van a
 * `console.warn`, que acaba en los registros de Vercel, que la dueña no abre
 * nunca. La única forma de saber si estaba bien puesto era hacer un pedido con
 * entrega y mirar el calendario — y si no aparecía, no había forma de saber si
 * era el identificador, el permiso o Google.
 *
 * Sólo admin: escribe en un calendario de fuera.
 */

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(req: Request) {
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  // La fecha la manda el navegador: el servidor vive en UTC y a partir de las
  // 8 de la tarde en Nueva York ya es "mañana" para él. El evento tiene que
  // caer en el día que ella ve al abrir su calendario, no en el del servidor.
  const body = (await req.json().catch(() => ({}))) as { fecha?: unknown };
  const hoy = typeof body.fecha === "string" && FECHA.test(body.fecha) ? body.fecha : new Date().toISOString().slice(0, 10);

  const resultado = await probarCalendario(hoy);
  // El resultado NUNCA es un error HTTP: que el calendario esté mal puesto no
  // es un fallo de esta ruta, es su respuesta. Un 500 aquí haría que la
  // pantalla dijera "no se pudo probar" en vez de decir qué pasa.
  //
  // Con QUIÉN y DÓNDE. Sin esto, un "no tiene permiso" obliga a creerse que la
  // cuenta que aparece en el calendario es la misma que está llamando y que el
  // calendario compartido es el que está configurado. Son dos suposiciones, y
  // cada una manda media hora al sitio equivocado. Ninguno de los dos datos es
  // secreto: el email de la cuenta ya está escrito en la lista de "se compartió
  // con" del propio calendario.
  return NextResponse.json({
    ...veredictoDePrueba(resultado),
    fecha: hoy,
    cuenta: process.env.FIREBASE_ADMIN_CLIENT_EMAIL || "",
    calendario: calendarioId(),
  });
}

/** Quitar el evento de prueba. */
export async function DELETE(req: Request) {
  const staff = await verifyStaff(req.headers.get("authorization"), ["admin"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const ok = await borrarPrueba();
  return NextResponse.json(ok ? { ok: true } : { ok: false, error: "No se pudo quitar el evento de prueba. Bórralo a mano desde el calendario." });
}

import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { agenda, esFecha, masDias, normalizarBloqueadas, type PedidoDelDia } from "@/lib/agenda";

export const runtime = "nodejs";

/** Cuántos días adelante se puede mirar. Un mes cubre cualquier encargo real. */
const DIAS = 31;

/**
 * Qué días se puede pedir. Pública, y a propósito.
 *
 * La web del cliente necesita pintar el calendario ANTES de que llene el
 * carrito: un día cerrado o completo tiene que verse al elegirlo, no aparecer
 * como un rechazo después de poner la tarjeta.
 *
 * Lo que sale de aquí es sólo el estado de cada día —libre, queda poco, lleno,
 * cerrado— y cuánto cabe todavía. **No sale ni un dato de ningún pedido**: ni
 * quién pidió, ni cuánto, ni por cuánto. Un cliente puede deducir que un día
 * está ocupado, que es exactamente lo que le estamos diciendo, y nada más.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const desdeParam = url.searchParams.get("desde");
  const desde = esFecha(desdeParam) ? desdeParam : new Date().toISOString().slice(0, 10);
  const hasta = masDias(desde, DIAS - 1);

  const cfgSnap = await adminDb().doc("config/store").get();
  const cfg = (cfgSnap.data() ?? {}) as Record<string, unknown>;

  // Una sola lectura del rango con cada fecha, y no una consulta por día:
  // treinta y una consultas para pintar un calendario es una factura de
  // Firestore que crece con cada visita a la tienda.
  const col = adminDb().collection("orders");
  const [porPedida, porConfirmada] = await Promise.all([
    col.where("pickupDate", ">=", desde).where("pickupDate", "<=", hasta).get(),
    col.where("confirmedDate", ">=", desde).where("confirmedDate", "<=", hasta).get(),
  ]);
  const porId = new Map<string, PedidoDelDia>();
  for (const snap of [porPedida, porConfirmada]) {
    snap.forEach((d) => {
      const o = d.data();
      // Sólo lo que hace falta para contar. Lo demás no sale de aquí.
      porId.set(d.id, {
        pickupDate: o.pickupDate ?? null,
        confirmedDate: o.confirmedDate ?? null,
        dozens: Number(o.dozens) || 0,
        cancelledAt: o.cancelledAt ?? null,
      });
    });
  }

  const dias = agenda(
    desde,
    DIAS,
    {
      blockedDates: normalizarBloqueadas(cfg.blockedDates),
      maxDozensPerDay: Number(cfg.maxDozensPerDay) || 0,
    },
    [...porId.values()]
  ).map((d) => ({
    fecha: d.fecha,
    estado: d.estado,
    // Infinity no sobrevive a JSON: se manda null, que el cliente lee como
    // "sin tope" en vez de como un cero que cerraría la tienda entera.
    quedan: Number.isFinite(d.quedan) ? d.quedan : null,
  }));

  return NextResponse.json(
    { dias },
    // Un minuto de caché: el calendario no tiene que ser exacto al segundo, y
    // el servidor de verdad sigue rechazando lo que no cabe.
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=60" } }
  );
}

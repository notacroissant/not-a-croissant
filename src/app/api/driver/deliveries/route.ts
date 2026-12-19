import { NextResponse } from "next/server";
import { adminDb, verifyStaff } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { effectiveTimeSlot } from '@/lib/serviceSchedule';
import type { Order } from "@/lib/types";
import { mayDriverViewOrder } from "@/lib/driverAssignment";

export const runtime = "nodejs";

/** Cuántos días atrás ve un repartidor sus entregas hechas. */
const DIAS_ATRAS = 3;

/**
 * Las entregas de un repartidor, y SÓLO lo que necesita para llevarlas.
 *
 * Antes el panel de reparto leía los pedidos directamente de Firestore con una
 * consulta por `fulfillment == "delivery"`, y las reglas se lo permitían. Eso le
 * daba a cualquier repartidor —un perfil de menos confianza, y muchas veces
 * temporal— el DOCUMENTO ENTERO de todas las entregas de la historia: la
 * dirección de casa, el teléfono y el email de cada cliente que alguna vez pidió
 * a domicilio, las notas internas del obrador, y el enlace al comprobante de
 * Zelle, que es la captura del banco del cliente y se abre con sólo pegarlo.
 *
 * Las reglas de Firestore no saben esconder campos: o se lee el documento o no
 * se lee. Por eso la proyección se hace aquí, en el servidor, y el repartidor
 * pasa a recibir una lista con lo justo: a quién, dónde, qué lleva y en qué
 * estado va.
 */
export async function GET(req: Request) {
  const staff = await verifyStaff(req.headers.get("authorization"), ["driver", "admin"]);
  if (!staff?.decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const rl = await rateLimit(`driver-deliveries:${clientIp(req)}`, 400, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  const desde = Date.now() - DIAS_ATRAS * 24 * 60 * 60 * 1000;
  const snap = await adminDb()
    .collection("orders")
    .where("fulfillment", "==", "delivery")
    .orderBy("createdAt", "desc")
    .limit(200)
    .get();

  const entregas = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
    .filter((o) => !o.cancelledAt)
    // A driver must never see customer contact details for another route.
    .filter((o) => staff.role === "admin" || mayDriverViewOrder(o, staff.decoded!.uid))
    // En reparto (listo o en camino), o entregado hace poco: lo entregado el
    // mes pasado no lo necesita nadie con una moto.
    .filter((o) => o.status === 2 || o.status === 3 || (o.status === 4 && o.createdAt >= desde))
    .map((o) => ({
      id: o.id,
      orderNum: o.orderNum,
      customerName: o.customerName,
      customerPhone: o.customerPhone ?? null,
      address: o.address ?? null,
      // `productId` va porque de él sale el nombre traducido del producto; de
      // precios no va ninguno.
      items: (o.items ?? []).map((i) => ({ productId: i.productId, name: i.name, emoji: i.emoji, qty: i.qty, unit: i.unit })),
      status: o.status,
      // Del dinero no va nada: ni el total, ni el método, ni si está pagado.
      // La pantalla de reparto no lo enseña, y lo que no se enseña no se manda.
      createdAt: o.createdAt,
      confirmedDate: o.confirmedDate ?? null,
      timeSlot: effectiveTimeSlot(o),
      deliveryWindowStart: o.deliveryWindowStart, deliveryWindowEnd: o.deliveryWindowEnd,
      pickupDate: o.pickupDate ?? null,
      locale: o.locale ?? "es",
    }));

  return NextResponse.json({ entregas });
}


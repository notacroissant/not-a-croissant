import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { rateLimit } from "@/lib/rateLimit";
import { comprobacionActiva, comprobarDireccion, textoDeDireccion } from "@/lib/direccionServer";
import { deliveryAreaIssue } from "@/lib/deliveryArea";

export const runtime = "nodejs";

/**
 * Comprobar una dirección mientras el cliente la escribe.
 *
 * Existe para que el aviso llegue ANTES de pagar. La comprobación de verdad —la
 * que decide qué se guarda— vuelve a hacerse al crear el pedido: esta es para
 * que nadie se entere de que su dirección no vale con la tarjeta ya en la mano.
 *
 * Con sesión y con límite, y las dos cosas por lo mismo: cada llamada le cuesta
 * dinero a la tienda. Sin eso, esto es un servicio de geocodificación gratis
 * para cualquiera que encuentre la URL, pagado por ella.
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Inicia sesión" }, { status: 401 });

  // Por cuenta y no por IP: una casa entera comparte IP, y el que escribe una
  // dirección rara no puede dejar sin comprobar al resto.
  const rl = await rateLimit(`direccion-${decoded.uid}`, 40, 10 * 60 * 1000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Demasiadas comprobaciones seguidas. Espera un momento." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  if (!comprobacionActiva()) {
    // This endpoint is a preview; order creation separately requires verified coverage.
    return NextResponse.json({ comprobada: false });
  }

  const body = (await req.json().catch(() => ({}))) as {
    line1?: unknown;
    city?: unknown;
    state?: unknown;
    zip?: unknown;
  };
  const texto = textoDeDireccion({
    line1: typeof body.line1 === "string" ? body.line1.slice(0, 200) : "",
    city: typeof body.city === "string" ? body.city.slice(0, 100) : "",
    state: typeof body.state === "string" ? body.state.slice(0, 40) : "",
    zip: typeof body.zip === "string" ? body.zip.slice(0, 20) : "",
  });
  if (!texto) return NextResponse.json({ comprobada: false });

  try {
    const cfg = (await adminDb().doc("config/store").get()).data() ?? {};
    const d = await comprobarDireccion(texto);
    if (!d) return NextResponse.json({ comprobada: false });
    return NextResponse.json({ comprobada: true, ...d, areaIssue: deliveryAreaIssue(d, cfg) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ comprobada: false });
  }
}

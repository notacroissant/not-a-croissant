import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { buildCatalog } from "@/lib/catalog";
import { kitchenConfig, preparationFor } from "@/lib/kitchen";

export const runtime = "nodejs";
/**
 * Se resuelve al pedirla, nunca al compilar.
 *
 * Con `revalidate` Next intentaba generarla durante el build, donde no hay
 * credenciales de Firebase: se guardaba un 502 en la caché y la red por debajo
 * quedaba inservible justo el día que hiciera falta. La caché se pide por
 * cabecera, que es la que responde a la petición de verdad.
 */
export const dynamic = "force-dynamic";

/**
 * El catálogo para la tienda, servido por el servidor.
 *
 * La tienda lee los productos directo de Firestore y eso sigue igual: es en
 * vivo, y un cambio de precio se ve al instante en la pantalla de quien esté
 * comprando. Esto es la RED por debajo.
 *
 * Hace falta desde que la tienda se puede mirar sin cuenta. Si las reglas de
 * Firestore que hay publicadas no dejan leer `products` sin sesión, la lectura
 * del navegador falla en silencio y el carrito se queda con el catálogo que
 * viene escrito en el código — o sea, con los precios de hace meses, enseñados
 * como si fueran los de hoy. Un precio viejo en una tienda abierta no es un
 * fallo de pantalla: es una venta a un precio que no es.
 *
 * Aquí se lee con el SDK de administración, que no pasa por las reglas, así que
 * responde igual con la sesión iniciada o sin ella.
 *
 * **Los precios mayoristas no salen.** Son la segunda lista, la de los cafés y
 * los negocios, y no tienen nada que hacer en el navegador de un cliente.
 */
export async function GET() {
  try {
    const db = adminDb();
    const [snap, preparationSnap] = await Promise.all([
      db.collection("products").get(), db.doc("kitchenConfig/settings").get(),
    ]);
    const docs: Record<string, Record<string, unknown>> = {};
    snap.forEach((d) => (docs[d.id] = d.data() as Record<string, unknown>));
    const productos = buildCatalog(docs).map((p) => ({
      ...p,
      wholesalePriceCents: null,
      wholesaleDozenPriceCents: null,
    }));
    // Un minuto: la tienda no cambia cada segundo, y esto ahorra lecturas.
    // Public classification only; kitchen orders, settings and staff data stay private.
    const config = kitchenConfig(preparationSnap.data());
    const preparations = Object.fromEntries(productos.map(p => [p.id, preparationFor(p.id, config)]));
    return NextResponse.json({ productos, preparations }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (e) {
    console.error("[catalog] no se pudo leer el catálogo", e);
    return NextResponse.json({ error: "No se pudo leer el catálogo" }, { status: 502 });
  }
}

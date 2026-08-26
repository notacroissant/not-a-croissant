import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";
import type { OrderItem } from "./types";

/**
 * Devolver al stock lo que un pedido cancelado ya no se lleva.
 *
 * Crear un pedido descuenta el stock de los productos que lo llevan. Cancelarlo
 * no lo devolvía —ni desde el panel, ni desde el cron que cancela los pedidos
 * abandonados—, así que el stock llevaba desviándose a la baja desde el primer
 * pedido cancelado de la historia: la tienda decía "agotado" con mercadería en
 * la mesa.
 *
 * Sólo tocan los productos que llevan `stock` numérico: sin doc o sin campo es
 * ilimitado, igual que al descontar. Y es best-effort a propósito: que un
 * incremento falle no puede impedir que un pedido se cancele.
 */
export async function devolverStock(items: OrderItem[] | undefined | null): Promise<void> {
  for (const it of items ?? []) {
    const qty = Math.floor(Number(it?.qty) || 0);
    if (!it?.productId || qty <= 0) continue;
    const ref = adminDb().doc(`products/${it.productId}`);
    try {
      const snap = await ref.get();
      // Sin doc, o con stock ilimitado, no hay nada que devolver. Escribirlo
      // igual CREARÍA un campo `stock` en un producto que no lo lleva, y a
      // partir de ahí ese producto se agotaría solo.
      if (!snap.exists || typeof snap.data()?.stock !== "number") continue;
      await ref.update({ stock: FieldValue.increment(qty) });
    } catch (e) {
      console.warn("[stock] no se pudo devolver", it.productId, (e as Error).message);
    }
  }
}

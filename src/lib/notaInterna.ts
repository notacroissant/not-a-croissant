import "server-only";
import { adminDb } from "./firebase/admin";

/**
 * La nota interna de un pedido, fuera del alcance del cliente.
 *
 * Vivía en el propio documento del pedido, y el cliente lee su pedido entero
 * desde el navegador: cualquier cosa que el obrador escribiera ahí —"llamó tres
 * veces", "no le cobres el envío", "cuidado con este"— le llegaba a la persona
 * de la que hablaba. La nota es para el obrador; el sitio de una nota privada no
 * puede ser el documento que lee quien no debe leerla.
 *
 * Se guarda en `orderNotes/{orderId}`, que las reglas dejan leer sólo al equipo.
 * Al escribir se BORRA además la del documento viejo: así la fuga se cierra
 * también en los pedidos que ya existían, sin migración aparte.
 */
export async function guardarNotaInterna(orderId: string, texto: string | null): Promise<void> {
  const nota = (texto ?? "").trim();
  const db = adminDb();
  await Promise.all([
    nota
      ? db.doc(`orderNotes/${orderId}`).set({ note: nota, updatedAt: Date.now() })
      : db.doc(`orderNotes/${orderId}`).delete().catch(() => {}),
    db.doc(`orders/${orderId}`).update({ adminNote: null }).catch(() => {}),
  ]);
}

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
  // Saving/clearing the private note and removing legacy customer-visible text
  // succeed together. A failed delete must not be reported as a saved note.
  const batch = db.batch();
  const noteRef = db.doc(`orderNotes/${orderId}`);
  if (nota) batch.set(noteRef, { note: nota, updatedAt: Date.now() });
  else batch.delete(noteRef);
  batch.update(db.doc(`orders/${orderId}`), { adminNote: null });
  await batch.commit();
}


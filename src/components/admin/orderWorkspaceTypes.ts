import type { Order } from "@/lib/types";
import type { TimeSlot } from "@/lib/serviceSchedule";
export type OrderWorkspaceTab = "pedido" | "pago" | "editar" | "notas";
export interface OrderActions {
  deadline?: (o: Order, date: string | null) => Promise<string | null>;
  saveNote: (o: Order, note: string) => Promise<boolean>;
  cancel: (o: Order, cancellationReason: string) => Promise<boolean>;
  refund: (o: Order, amountCents?: number) => Promise<boolean>;
  confirmDate: (o: Order, date: string, timeSlot: TimeSlot | null) => Promise<boolean>;
  /**
   * Pedirle a Stripe que le mande la factura al cliente. Devuelve el mensaje
   * de error, o null si salió bien.
   */
  invoice: (o: Order) => Promise<string | null>;
  /** Corregir a mano si está pagado y por qué medio. Devuelve el error, o null. */
  payment: (payload: Record<string, unknown>) => Promise<string | null>;
  /** Fijar el estado del pedido, también hacia atrás. Devuelve el error, o null. */
  setStatus: (o: Order, status: number) => Promise<string | null>;
  /**
   * Editar productos, cantidades y descuento. Devuelve el MENSAJE de error, o
   * null si salió bien — y no un booleano como las demás: esta puede fallar por
   * un motivo que el obrador tiene que leer ("solo quedan 4 de clásicas"), y un
   * `false` mudo lo dejaría tocando Guardar sin saber qué pasa.
   */
  edit: (payload: Record<string, unknown>) => Promise<string | null>;
}


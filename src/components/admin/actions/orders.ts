import type { Order } from "@/lib/types";
import type { TimeSlot } from "@/lib/serviceSchedule";
import type { GetAdminToken } from "./types";

export function createOrderActions(getToken: GetAdminToken) {
  async function verifyPayment(o: Order) {
    const token = await getToken();
    if (!token) throw new Error("Tu sesión terminó. Vuelve a iniciar sesión.");
    const response = await fetch("/api/orders/verify-payment", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        orderId: o.id,
        bankConfirmed: true,
        expectedTotalCents: o.totalCents,
        proofRevision: o.zelleProofRevision ?? null,
      }),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(
        result.error || "No se pudo confirmar el pago. Inténtalo de nuevo.",
      );
    }
  }

  /**
   * Crea el pedido manual y devuelve su id, o null si no salió.
   *
   * El id hace falta: el comprobante de Zelle se sube a una carpeta que lleva
   * el número del pedido, así que no hay dónde ponerlo hasta que el pedido
   * existe. Antes esto devolvía sólo sí/no.
   */
  async function createManualOrder(
    payload: Record<string, unknown>,
  ): Promise<string | null> {
    const token = await getToken();
    if (!token) return null;
    const res = await fetch("/api/admin/manual-order", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const d = (await res.json().catch(() => ({}))) as {
      orderId?: string;
      error?: string;
    };
    if (!res.ok)
      throw new Error(
        d.error ||
          "No se pudo crear el pedido. Reintenta con los mismos datos.",
      );
    return d.orderId ?? null;
  }

  /**
   * Como orderAction, pero devuelve el MENSAJE de error en vez de un booleano.
   *
   * Las rutas nuevas rechazan por motivos que el obrador tiene que leer —"este
   * pedido lo cobró Stripe", "un pedido de retiro no pasa por en camino"— y un
   * `false` mudo lo dejaría tocando el mismo botón sin saber qué pasa.
   */
  async function postAdmin(
    path: string,
    payload: Record<string, unknown>,
  ): Promise<string | null> {
    const token = await getToken();
    if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
    const res = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      return typeof data.error === "string" && data.error
        ? data.error
        : "No se pudo guardar.";
    return null;
  }

  async function orderAction(
    path: string,
    orderId: string,
    extra?: Record<string, unknown>,
  ) {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ orderId, ...extra }),
    });
    return res.ok;
  }
  async function resolutionAction(
    path: string,
    orderId: string,
    extra: Record<string, unknown>,
  ) {
    const error = await postAdmin(path, { orderId, ...extra });
    if (error) throw new Error(error);
    return true;
  }
  const orderActions = {
    saveNote: (o: Order, note: string) =>
      orderAction("/api/orders/note", o.id, { note }),
    cancel: (o: Order, cancellationReason: string) =>
      resolutionAction("/api/orders/cancel", o.id, {
        expectedRefundedCents: o.refundedCents ?? 0,
        cancellationReason,
      }),
    refund: (o: Order, amountCents?: number) =>
      resolutionAction("/api/orders/refund", o.id, {
        expectedRefundedCents: o.refundedCents ?? 0,
        ...(amountCents != null ? { amountCents } : {}),
      }),
    confirmDate: (o: Order, date: string, timeSlot: TimeSlot | null) =>
      orderAction("/api/orders/confirm-date", o.id, { date, timeSlot }),
    deadline: (o: Order, date: string | null) => postAdmin("/api/admin/orders/due-date", {
      orderId: o.id, previous: o.paymentDueDate ?? null, delivery: o.confirmedDate ?? null, date,
    }),
    invoice: async (o: Order) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
      const res = await fetch("/api/admin/orders/invoice", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ orderId: o.id, expectedDueDate: o.paymentDueDate ?? null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        return typeof data.error === "string" && data.error
          ? data.error
          : "Stripe no pudo mandar la factura.";
      return null;
    },
    payment: (payload: Record<string, unknown>) =>
      postAdmin("/api/admin/orders/payment", payload),
    setStatus: (o: Order, status: number) =>
      postAdmin("/api/admin/orders/status", { orderId: o.id, status }),
    edit: async (payload: Record<string, unknown>) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
      const res = await fetch("/api/admin/orders/edit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        return typeof data.error === "string" && data.error
          ? data.error
          : "No se pudo guardar el pedido.";
      return null;
    },
  };

  return { verifyPayment, createManualOrder, orderActions };
}


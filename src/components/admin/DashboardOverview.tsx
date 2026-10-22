"use client";

import { paymentDate } from "@/lib/paymentDate";
import workspaceStyles from "@/components/admin/workspaceTools.module.css";
import { useState } from "react";
import Link from "next/link";
import { fmtCents } from "@/lib/format";
import PushToggle from "@/components/portal/PushToggle";
import Icon from "@/components/ui/Icon";
import TodayProduction from "@/components/admin/TodayProduction";
import { isTestOrder, kitchenDate } from "@/lib/kitchen";
import { useKitchenToday } from "@/components/kitchen/useKitchenToday";
import { type Section } from "@/lib/panelNav";
import type { Order } from "@/lib/types";
import OrderSummaryRow from "@/components/admin/OrderSummaryRow";
import { ingresoDe } from "@/lib/ingresos";
import BackupStatus from "@/components/admin/BackupStatus";
import { useConfigTienda } from "@/components/admin/useConfigTienda";

export function ProductionTab({ onOpenOrder }: { onOpenOrder: (id: string) => void }) {
  const today = useKitchenToday();
  const [selected, setSelected] = useState("");
  const date = selected || today;
  if (!date) return <p role="status">Cargando fecha…</p>;
  return (
    <>
      <label className="card" style={{ padding: 16 }}>
        Fecha de producción{" "}
        <input type="date" value={date} onChange={(event) => setSelected(event.target.value)} />
      </label>
      <TodayProduction date={date} title="Producción del día" onOpenOrder={onOpenOrder} />
      <Link className="btn" href={`/app/obrador?date=${encodeURIComponent(date)}&view=production`}>
        Abrir planificación completa →
      </Link>
    </>
  );
}

export function HoyTab({
  orders,
  go,
  onOpen,
  onOpenOrder,
  preorderCount,
}: {
  orders: Order[];
  go: (s: Section) => void;
  onOpen: (order: Order, tab?: "pedido" | "pago") => void;
  onOpenOrder: (id: string) => void;
  preorderCount: number;
}) {
  const today = useKitchenToday();
  const { abierta } = useConfigTienda();
  const [queue, setQueue] = useState<"payments" | "coordinate" | null>(null);
  const live = orders.filter(
    (o) => !o.cancelledAt && o.paymentStatus !== "refunded" && !isTestOrder(o, o.adminNote || ""),
  );
  const pendingPayments = live.filter(
    (o) =>
      (o.paymentMethod === "zelle" && o.paymentStatus === "pending") ||
      (o.stripeInvoiceId &&
        o.stripeInvoiceStatus !== "void" &&
        (o.paymentStatus !== "paid" || o.stripeInvoiceSyncReview)),
  );
  const toCoordinate = live.filter((o) => o.status < 4 && !o.confirmedDate);
  const todayRevenue = live
    .filter(
      (o) =>
        o.paymentStatus === "paid" &&
        !!paymentDate(o) &&
        kitchenDate(new Date(paymentDate(o)!)) === today,
    )
    .reduce((a, o) => a + ingresoDe(o), 0);

  return (
    <>
      <BackupStatus compact />
      <div className="card today-store">
        <span>
          <strong>Tienda {abierta ? "abierta" : "cerrada"}</strong>
          <small>Apertura, días disponibles y franjas de entrega.</small>
        </span>
        <button className="btn" onClick={() => go("disponibilidad")}>
          Ver calendario →
        </button>
      </div>
      <div className={workspaceStyles.heading}>
        <div>
          <h2>Por atender</h2>
          <p>Empieza por lo que necesita una respuesta.</p>
        </div>
      </div>
      <section className="today-actions" aria-label="Tareas pendientes">
        {pendingPayments.length > 0 && (
          <button className="card" onClick={() => setQueue("payments")}>
            <strong>{pendingPayments.length}</strong>
            <span>
              Pagos por revisar<small>Zelle y facturas de clientes</small>
            </span>
            <span aria-hidden="true">→</span>
          </button>
        )}
        {toCoordinate.length > 0 && (
          <button className="card" onClick={() => setQueue("coordinate")}>
            <strong>{toCoordinate.length}</strong>
            <span>
              Fechas por confirmar<small>Pedidos que necesitan coordinación</small>
            </span>
            <span aria-hidden="true">→</span>
          </button>
        )}
        {preorderCount > 0 && (
          <button className="card" onClick={() => go("solicitudes")}>
            <strong>{preorderCount}</strong>
            <span>
              Solicitudes web<small>Personas que esperan una respuesta</small>
            </span>
            <span aria-hidden="true">→</span>
          </button>
        )}
      </section>
      {!pendingPayments.length && !toCoordinate.length && !preorderCount && (
        <p className="card" style={{ padding: 16 }}>
          Todo al día en los pedidos cargados. Puedes continuar con la producción.
        </p>
      )}
      {queue && (
        <section aria-label="Pedidos por atender" style={{ display: "grid", gap: 10 }}>
          <div className={workspaceStyles.heading}>
            <h2>{queue === "payments" ? "Pagos por revisar" : "Fechas por confirmar"}</h2>
            <button className="btn" onClick={() => setQueue(null)}>
              Ocultar
            </button>
          </div>
          {(queue === "payments" ? pendingPayments : toCoordinate).map((order) => (
            <OrderSummaryRow
              key={order.id}
              order={order}
              onOpen={(o) => onOpen(o, queue === "payments" ? "pago" : "pedido")}
            />
          ))}
          {!(queue === "payments" ? pendingPayments : toCoordinate).length && (
            <p>Ya no quedan pedidos pendientes en esta lista.</p>
          )}
        </section>
      )}
      <TodayProduction date={today} onOpenOrder={onOpenOrder} />
      <div className={workspaceStyles.heading}>
        <h2>Accesos rápidos</h2>
      </div>
      <div className={workspaceStyles.quickLinks}>
        <button onClick={() => go("pedidos")}>
          <Icon name="box" size={20} />
          Ver pedidos
        </button>
        <button onClick={() => go("productos")}>
          <Icon name="store" size={20} />
          Precios y productos
        </button>
      </div>
      <details className="card today-more">
        <summary>Ingresos y avisos</summary>
        <p>
          Cobrado hoy en los pedidos cargados: <strong>{fmtCents(todayRevenue)}</strong>
        </p>
        <button className="btn" onClick={() => go("ventas")}>
          Ver ventas →
        </button>
        <PushToggle />
      </details>
    </>
  );
}

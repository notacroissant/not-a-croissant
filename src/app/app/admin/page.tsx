"use client";

import CustomersWorkspace from "@/components/admin/CustomersWorkspace";
import workspaceStyles from "@/components/admin/workspaceTools.module.css";
import WebsiteSales from "@/components/admin/WebsiteSales";
import OrdersList, { type OrderListFilter } from "@/components/admin/OrdersList";
import { useAdminOrders } from "@/components/admin/useAdminOrders";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { collection, onSnapshot, query } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useWhatsappUnread } from "@/components/admin/useWhatsappUnread";
import { useInvoiceSync } from "@/components/portal/useInvoiceSync";
import Icon, { IconLabel } from "@/components/ui/Icon";
import { usePanelNavigation } from "@/components/admin/usePanelNavigation";
import DeliveryScheduleSettings from "@/components/admin/DeliveryScheduleSettings";
import { type TimeSlot } from "@/lib/serviceSchedule";
import { isTestOrder } from "@/lib/kitchen";
import AdminBar, { AdminSidebar } from "@/components/admin/AdminBar";
import { GROUP_OF, navFor, SECTION_INFO, type Section } from "@/lib/panelNav";
import PanelTour from "@/components/admin/PanelTour";
import { type TextActions } from "@/components/admin/TextosTab";
import CorreosTab, { type CorreosActions } from "@/components/admin/CorreosTab";
import PreorderInbox from "@/components/admin/PreorderInbox";
import EquipoTab, { type TeamRole } from "@/components/admin/EquipoTab";
import RegistroTab from "@/components/admin/RegistroTab";
import type { Coupon, Order } from "@/lib/types";
import { type Badge } from "@/lib/badges";
import type { CustomerMeta } from "@/app/api/admin/customer-meta/route";
import type { DeletableUser } from "@/app/api/admin/team/route";
import { type DeleteAccountActions } from "@/components/admin/DeleteAccountBlock";
import OrderWorkspace from "@/components/admin/OrderWorkspace";
import type { OrderWorkspaceTab } from "@/components/admin/orderWorkspaceTypes";
import { useNewAdminOrders } from "@/components/admin/useNewAdminOrders";
import { sortAdminOrders } from "@/lib/adminOrderSort";
import PendingPayments from "@/components/admin/PendingPayments";
import LaSemana from "@/components/admin/LaSemana";
import type { TeamMember } from "@/app/api/admin/team/route";
import type { AuditRow } from "@/app/api/admin/audit/route";
import type { InviteRow } from "@/app/api/admin/invites/route";
import { GlobalSearchResults } from "@/components/admin/GlobalSearchResults";
import { ProductionTab, HoyTab } from "@/components/admin/DashboardOverview";
import { NuevoPedidoForm } from "@/components/admin/ManualOrderForm";
import { ProductosTab } from "@/components/admin/ProductCatalog";
import { NegocioTab, PaginaTab } from "@/components/admin/StoreSettings";
import { PromosTab } from "@/components/admin/PromotionsWorkspace";

const WhatsAppInbox = dynamic(() => import("@/components/admin/WhatsAppInbox"), {
  loading: () => <p>Cargando WhatsApp…</p>,
});
const AccountingWorkspace = dynamic(
  () => import("@/components/admin/accounting/AccountingWorkspace"),
  { loading: () => <p>Cargando recetas y costos…</p> },
);

type StatusFilter = OrderListFilter;

export default function AdminPage() {
  const { user, profile, loading, isAdmin, isEditor, isStaff, getToken } = useAuth();
  const router = useRouter();
  const orderFeed = useAdminOrders(user?.uid, isAdmin);
  const ordersRaw = orderFeed.orders;
  const whatsappUnread = useWhatsappUnread(isAdmin);
  const [notas, setNotas] = useState<Record<string, string>>({});
  const ready = orderFeed.ready;
  const [preorderCount, setPreorderCount] = useState(0);
  const [error, setError] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedOrderTab, setSelectedOrderTab] = useState<OrderWorkspaceTab>("pedido");
  const openOrderId = (id: string, tab: OrderWorkspaceTab = "pedido") => {
    setSelectedOrderTab(tab);
    setSelectedOrderId(id);
  };
  const openOrder = (order: Order, tab: OrderWorkspaceTab = "pedido") => openOrderId(order.id, tab);
  // Editors land on the only domain they have: the catalog.
  const [section, setSection, navigationReady] = usePanelNavigation(
    isEditor,
    profile ? user?.uid : undefined,
  );
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (contentRef.current && !window.location.hash) contentRef.current.scrollTop = 0;
  }, [section]);
  const invoiceSync = useInvoiceSync(
    ordersRaw,
    isAdmin && !selectedOrderId && ["hoy", "pedidos", "pagos", "ventas"].includes(section),
  );
  // Global search (jump to an order/customer from anywhere) + seeds that pre-fill
  // the per-tab search boxes when a result is picked. `n` is a nonce so picking
  // the same result twice still re-triggers the effect.
  const [gq, setGq] = useState("");
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  useEffect(() => {
    setGlobalSearchOpen(false);
    setGq("");
  }, [section]);
  const [orderSeed, setOrderSeed] = useState<{
    q: string;
    n: number;
    filter?: StatusFilter;
  } | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href),
      q = url.searchParams.get("q");
    if (q && url.searchParams.get("s") === "pedidos") {
      setOrderSeed({ q: q.slice(0, 120), n: Date.now() });
      url.searchParams.delete("q");
      window.history.replaceState(null, "", url);
    }
  }, []);
  const [customerSeed, setCustomerSeed] = useState<{ q: string; n: number } | null>(null);
  // Bumped by the floating "＋" button to jump to Pedidos with the manual form open.
  const [manualOpenNonce, setManualOpenNonce] = useState(0);

  useEffect(() => {
    if (!loading && profile && !isStaff) router.replace("/app");
  }, [loading, profile, isStaff, router]);

  /**
   * Las notas internas, que ya no viven en el pedido.
   *
   * Estaban en el propio documento del pedido, y el cliente lo lee entero desde
   * su navegador: la nota que el obrador escribía sobre él le llegaba. Ahora
   * están en `orderNotes`, que sólo lee el equipo, y aquí se vuelven a pegar al
   * pedido para que el resto del panel no note el cambio.
   */
  useEffect(() => {
    if (!user || !isAdmin) return;
    const unsub = onSnapshot(
      collection(db, "orderNotes"),
      (snap) => {
        const next: Record<string, string> = {};
        snap.forEach((d) => {
          const n = d.data()?.note;
          if (typeof n === "string" && n.trim()) next[d.id] = n;
        });
        setNotas(next);
      },
      () => setNotas({}),
    );
    return unsub;
  }, [user, isAdmin]);

  const orders = useMemo(
    // La nota privada manda sobre la que quedara en el documento viejo.
    () => ordersRaw.map((o) => (notas[o.id] ? { ...o, adminNote: notas[o.id] } : o)),
    [ordersRaw, notas],
  );

  const newOrderState = useNewAdminOrders(
    orders,
    isAdmin ? user?.uid : undefined,
    ready && !orderFeed.error,
  );
  const unreadOrders = sortAdminOrders(
    orders.filter((order) => newOrderState.unread.includes(order.id)),
  );

  if (loading || (profile && (!isStaff || !navigationReady))) {
    return (
      <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
        <div className="spinner" />
      </div>
    );
  }

  async function verifyPayment(o: Order) {
    const token = await getToken();
    if (!token) throw new Error("Tu sesión terminó. Vuelve a iniciar sesión.");
    const response = await fetch("/api/orders/verify-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        orderId: o.id,
        bankConfirmed: true,
        expectedTotalCents: o.totalCents,
        proofRevision: o.zelleProofRevision ?? null,
      }),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || "No se pudo confirmar el pago. Inténtalo de nuevo.");
    }
  }

  async function saveProduct(patch: Record<string, unknown>) {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/products", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(patch),
    });
    return res.ok;
  }
  async function deleteProduct(id: string) {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(`/api/admin/products?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok;
  }
  async function saveConfig(patch: Record<string, unknown>) {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/config", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(patch),
    });
    return res.ok;
  }
  const productActions = { save: saveProduct, remove: deleteProduct, saveConfig };

  /**
   * Crea el pedido manual y devuelve su id, o null si no salió.
   *
   * El id hace falta: el comprobante de Zelle se sube a una carpeta que lleva
   * el número del pedido, así que no hay dónde ponerlo hasta que el pedido
   * existe. Antes esto devolvía sólo sí/no.
   */
  async function createManualOrder(payload: Record<string, unknown>): Promise<string | null> {
    const token = await getToken();
    if (!token) return null;
    const res = await fetch("/api/admin/manual-order", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const d = (await res.json().catch(() => ({}))) as { orderId?: string };
    return d.orderId ?? null;
  }

  async function sendBroadcast(
    subject: string,
    message: string,
  ): Promise<{ sent: number; total: number } | null> {
    const token = await getToken();
    if (!token) return null;
    const res = await fetch("/api/admin/broadcast", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ subject, message }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return { sent: Number(data.sent) || 0, total: Number(data.total) || 0 };
  }

  async function listCoupons(): Promise<Coupon[]> {
    const token = await getToken();
    if (!token) throw new Error("Recarga la página para verificar tu sesión.");
    const res = await fetch("/api/admin/coupons", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error("No se pudieron cargar los cupones.");
    return (await res.json()).coupons as Coupon[];
  }
  async function saveCoupon(patch: Record<string, unknown>): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/coupons", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error((await res.json()).error || "No se pudo guardar el cambio.");
    return true;
  }
  async function deleteCoupon(code: string): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(`/api/admin/coupons?code=${encodeURIComponent(code)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error((await res.json()).error || "No se pudo guardar el cambio.");
    return true;
  }
  const couponActions = {
    list: listCoupons,
    save: saveCoupon,
    remove: deleteCoupon,
    metrics: true,
  };

  // Customer badges (custom, on top of the builtin set) + per-customer meta.
  async function listBadges(): Promise<Badge[]> {
    const token = await getToken();
    if (!token) throw new Error("Sesión no disponible");
    const res = await fetch("/api/admin/badges", { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error("No se pudieron cargar las etiquetas");
    return (await res.json()).badges as Badge[];
  }
  async function saveBadge(patch: Record<string, unknown>): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/badges", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(patch),
    });
    return res.ok;
  }
  async function deleteBadge(id: string): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(`/api/admin/badges?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok;
  }
  const badgeActions = { list: listBadges, save: saveBadge, remove: deleteBadge };

  async function listCustomerMeta(): Promise<CustomerMeta[]> {
    const token = await getToken();
    if (!token) throw new Error("Sesión no disponible");
    const res = await fetch("/api/admin/customer-meta", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error("No se pudieron cargar las fichas");
    return (await res.json()).metas as CustomerMeta[];
  }
  async function saveCustomerMeta(patch: Record<string, unknown>): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/customer-meta", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(patch),
    });
    return res.ok;
  }
  const customerMetaActions = { list: listCustomerMeta, save: saveCustomerMeta };

  // Team (roles) + audit log. Both are admin-only reads; the role change returns
  // the API's own Spanish message so the panel can show exactly why it refused.
  // On failure these THROW (with the API's Spanish message when there is one):
  // an error must never render as "empty team" / "clean audit log ✓".
  async function listTeam(q?: string): Promise<{ team: TeamMember[]; results: TeamMember[] }> {
    const token = await getToken();
    if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
    const url = q ? `/api/admin/team?q=${encodeURIComponent(q)}` : "/api/admin/team";
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      throw new Error(
        typeof data.error === "string" && data.error ? data.error : "No se pudo cargar el equipo.",
      );
    return {
      team: (data.team ?? []) as TeamMember[],
      results: (data.results ?? []) as TeamMember[],
    };
  }
  async function setTeamRole(uid: string, role: TeamRole): Promise<string | null> {
    const token = await getToken();
    if (!token) return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
    const res = await fetch("/api/admin/team", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ uid, role }),
    });
    if (res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return typeof data.error === "string" && data.error ? data.error : "No se pudo cambiar el rol.";
  }
  /** Invitations by email — the only path for someone with no account yet. */
  // Los correos automáticos: cuáles salen y a quién van los avisos internos.
  // Igual que los textos, pasa por la API: `config` no se escribe desde el
  // navegador, y además esto es sólo de admin (apagar un correo decide si un
  // cliente que pagó recibe algo).
  const correosActions: CorreosActions = {
    list: async () => {
      const token = await getToken();
      if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch("/api/admin/emails", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(
          typeof data.error === "string" && data.error
            ? data.error
            : "No se pudieron cargar los correos.",
        );
      return { apagados: data.apagados ?? [], avisosInternos: data.avisosInternos ?? [] };
    },
    save: async (cambios) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
      const res = await fetch("/api/admin/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(cambios),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return null;
      return typeof data.error === "string" && data.error
        ? data.error
        : "No se pudieron guardar los correos.";
    },
    preview: async (correo, idioma) => {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(
        `/api/admin/emails/preview?correo=${encodeURIComponent(correo)}&idioma=${encodeURIComponent(idioma)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      return data && typeof data.html === "string"
        ? { asunto: String(data.asunto ?? ""), html: data.html }
        : null;
    },
  };

  // Los textos de la página. Guardar y restaurar pasan por la API porque la
  // colección `config` es de escritura sólo desde el servidor (firestore.rules).
  const textActions: TextActions = {
    list: async () => {
      const token = await getToken();
      if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch("/api/admin/texts", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(
          typeof data.error === "string" && data.error
            ? data.error
            : "No se pudieron cargar los textos.",
        );
      return data.overrides ?? {};
    },
    save: async (changes) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
      const res = await fetch("/api/admin/texts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ changes }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return null;
      return typeof data.error === "string" && data.error
        ? data.error
        : "No se pudieron guardar los textos.";
    },
    reset: async () => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
      const res = await fetch("/api/admin/texts", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return null;
      return typeof data.error === "string" && data.error
        ? data.error
        : "No se pudieron restaurar los textos.";
    },
  };

  const inviteActions = {
    list: async () => {
      const token = await getToken();
      if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch("/api/admin/invites", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new Error(
          typeof data.error === "string" && data.error
            ? data.error
            : "No se pudieron cargar las invitaciones.",
        );
      return (data.invites ?? []) as InviteRow[];
    },
    send: async (email: string, role: TeamRole, locale: "es" | "en"): Promise<string | null> => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
      const res = await fetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ email, role, locale }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        // Resend can be unconfigured (dev, unverified domain) — say so instead of
        // leaving the owner waiting for an email that never left.
        return data.emailSent === false
          ? "La invitación quedó creada, pero el email no salió (revisa la configuración de Resend)."
          : null;
      }
      return typeof data.error === "string" && data.error
        ? data.error
        : "No se pudo enviar la invitación.";
    },
    revoke: async (inviteToken: string) => {
      const token = await getToken();
      if (!token) return false;
      const res = await fetch(`/api/admin/invites?token=${encodeURIComponent(inviteToken)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.ok;
    },
  };
  // Looking up + deleting an account. Shared by Equipo and by the customer
  // cards, so both sides ask the same server the same question.
  const accountActions: DeleteAccountActions = {
    // THROWS on failure: a lookup that quietly failed must never render as a
    // deletable account (same discipline as listTeam / listAudit).
    inspect: async (uid: string) => {
      const token = await getToken();
      if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch(`/api/admin/team?uid=${encodeURIComponent(uid)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No pudimos revisar esta cuenta.");
      return data as DeletableUser;
    },
    remove: async (uid: string) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
      const res = await fetch(`/api/admin/team?uid=${encodeURIComponent(uid)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return data.error || "No se pudo borrar la cuenta.";
      return null;
    },
  };
  const teamActions = {
    list: listTeam,
    setRole: setTeamRole,
    account: accountActions,
    invites: inviteActions,
  };

  async function listAudit(
    onlyFlagged: boolean,
  ): Promise<{ entries: AuditRow[]; truncated: boolean }> {
    const token = await getToken();
    if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
    const res = await fetch(`/api/admin/audit?limit=150${onlyFlagged ? "&flagged=1" : ""}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      throw new Error(
        typeof data.error === "string" && data.error
          ? data.error
          : "No se pudo cargar el registro.",
      );
    return { entries: (data.entries ?? []) as AuditRow[], truncated: data.truncated === true };
  }
  const auditActions = { list: listAudit };

  /**
   * Como orderAction, pero devuelve el MENSAJE de error en vez de un booleano.
   *
   * Las rutas nuevas rechazan por motivos que el obrador tiene que leer —"este
   * pedido lo cobró Stripe", "un pedido de retiro no pasa por en camino"— y un
   * `false` mudo lo dejaría tocando el mismo botón sin saber qué pasa.
   */
  async function postAdmin(path: string, payload: Record<string, unknown>): Promise<string | null> {
    const token = await getToken();
    if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      return typeof data.error === "string" && data.error ? data.error : "No se pudo guardar.";
    return null;
  }

  async function orderAction(path: string, orderId: string, extra?: Record<string, unknown>) {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId, ...extra }),
    });
    return res.ok;
  }
  async function resolutionAction(path: string, orderId: string, extra: Record<string, unknown>) {
    const error = await postAdmin(path, { orderId, ...extra });
    if (error) throw new Error(error);
    return true;
  }
  const orderActions = {
    saveNote: (o: Order, note: string) => orderAction("/api/orders/note", o.id, { note }),
    cancel: (o: Order) =>
      resolutionAction("/api/orders/cancel", o.id, { expectedRefundedCents: o.refundedCents ?? 0 }),
    refund: (o: Order, amountCents?: number) =>
      resolutionAction("/api/orders/refund", o.id, {
        expectedRefundedCents: o.refundedCents ?? 0,
        ...(amountCents != null ? { amountCents } : {}),
      }),
    confirmDate: (o: Order, date: string, timeSlot: TimeSlot | null) =>
      orderAction("/api/orders/confirm-date", o.id, { date, timeSlot }),
    invoice: async (o: Order) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
      const res = await fetch("/api/admin/orders/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: o.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok)
        return typeof data.error === "string" && data.error
          ? data.error
          : "Stripe no pudo mandar la factura.";
      return null;
    },
    payment: (payload: Record<string, unknown>) => postAdmin("/api/admin/orders/payment", payload),
    setStatus: (o: Order, status: number) =>
      postAdmin("/api/admin/orders/status", { orderId: o.id, status }),
    edit: async (payload: Record<string, unknown>) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
      const res = await fetch("/api/admin/orders/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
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

  // Keep task badges aligned with the operational lists, excluding test orders.
  const realOrders = orders.filter((o) => !isTestOrder(o, o.adminNote || ""));
  const operationalOrders = realOrders.filter(
    (o) => !o.cancelledAt && o.paymentStatus !== "refunded",
  );
  const zellePendingCount = operationalOrders.filter(
    (o) => o.paymentMethod === "zelle" && o.paymentStatus === "pending" && !o.cancelledAt,
  ).length;
  const toCoordinateCount = operationalOrders.filter(
    (o) => o.status < 4 && !o.cancelledAt && !o.confirmedDate,
  ).length;

  const invoicePendingCount = operationalOrders.filter(
    (o) =>
      o.stripeInvoiceId &&
      o.stripeInvoiceStatus !== "void" &&
      (o.paymentStatus !== "paid" || o.stripeInvoiceSyncReview),
  ).length;
  const sectionBadge = (s: Section) =>
    s === "whatsapp"
      ? whatsappUnread
      : s === "pedidos"
        ? toCoordinateCount
        : s === "solicitudes"
          ? preorderCount
          : s === "pagos"
            ? zellePendingCount + invoicePendingCount
            : 0;
  // The bar an editor sees is a different shape, so every lookup goes through it.
  const nav = navFor(isEditor);
  const groupBadge = (key: string) =>
    nav.find((g) => g.key === key)?.sections.reduce((n, s) => n + sectionBadge(s.key), 0) ?? 0;
  const activeGroup = isEditor ? section : GROUP_OF[section];
  const groupMeta = nav.find((g) => g.key === activeGroup) ?? nav[0];

  return (
    <>
      {user && <PanelTour role={isEditor ? "editor" : "admin"} uid={user.uid} />}
      <div className="admin-workspace">
        <AdminSidebar nav={nav} section={section} badgeOf={sectionBadge} onPick={setSection} />
        <div className={`admin-main ${workspaceStyles.main}`}>
          <header className="admin-header">
            <div>
              <span className="admin-eyebrow">NOT. / {groupMeta.label}</span>
              <h1 className="admin-title">{SECTION_INFO[section].title}</h1>
            </div>
            <div className="admin-header-actions">
              {isAdmin && (
                <button
                  className={`btn btn-terracotta ${workspaceStyles.newOrder}`}
                  aria-label="Crear pedido"
                  onClick={() => setManualOpenNonce(Date.now())}
                >
                  <Icon name="plus" size={16} />
                  <span>Pedido</span>
                </button>
              )}
              <details
                key={section}
                className="admin-utilities"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.currentTarget.open = false;
                    e.currentTarget.querySelector("summary")?.focus();
                  }
                }}
              >
                <summary
                  aria-label={`Más opciones de ${SECTION_INFO[section].title.toLowerCase()}`}
                >
                  <Icon name="dots" size={20} />
                </summary>
                <div>
                  <button
                    className={workspaceStyles.utilityAction}
                    onClick={(e) => {
                      setGlobalSearchOpen(true);
                      e.currentTarget.closest("details")!.open = false;
                    }}
                  >
                    Buscar en todo el panel
                  </button>
                  {groupMeta.sections
                    .filter((s) => s.key !== section)
                    .map((s) => (
                      <button
                        key={s.key}
                        className={workspaceStyles.utilityAction}
                        onClick={(e) => {
                          e.currentTarget.closest("details")!.open = false;
                          setSection(s.key);
                        }}
                      >
                        {s.label}
                        {sectionBadge(s.key) ? ` · ${sectionBadge(s.key)}` : ""}
                      </button>
                    ))}
                  {isAdmin && section === "produccion" && (
                    <Link href="/app/obrador">
                      <Icon name="flame" size={16} /> Abrir obrador
                    </Link>
                  )}
                  <details className={workspaceStyles.sectionHelp}>
                    <summary>Ayuda de esta sección</summary>
                    <p>{SECTION_INFO[section].desc}</p>
                    <p>{SECTION_INFO[section].help}</p>
                  </details>
                  <Link href="/app/ayuda">
                    <Icon name="chat" size={16} /> Ayuda del panel
                  </Link>
                  <Link href="/app">
                    <Icon name="store" size={16} /> Ver tienda
                  </Link>
                </div>
              </details>
            </div>
          </header>

          {/* Find a task or a record; each role sees only its allowed destinations. */}
          {globalSearchOpen && (
            <div className="admin-search">
              <Icon name="search" size={18} />
              <input
                className="field"
                type="search"
                aria-label="Buscar en el panel"
                autoFocus
                placeholder={
                  isEditor
                    ? "Buscar productos, fotos, contenido…"
                    : "Buscar pedidos, clientes o una tarea…"
                }
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setGq("");
                    setGlobalSearchOpen(false);
                  }
                }}
                value={gq}
                onChange={(e) => setGq(e.target.value)}
                style={{ width: "100%", fontSize: 13 }}
              />
              {gq.trim().length >= 2 && (
                <GlobalSearchResults
                  orders={isEditor ? [] : orders}
                  editor={isEditor}
                  onPickSection={(s, hash) => {
                    setSection(s, hash);
                    setGq("");
                  }}
                  query={gq}
                  onPickOrder={(o) => {
                    openOrder(o);
                    setGq("");
                  }}
                  onPickCustomer={(c) => {
                    setSection("clientes");
                    setCustomerSeed({ q: c, n: Date.now() });
                    setGq("");
                  }}
                />
              )}
              <button
                className="btn"
                aria-label="Cerrar búsqueda global"
                onClick={() => {
                  setGq("");
                  setGlobalSearchOpen(false);
                }}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
          )}

          {isAdmin && unreadOrders.length > 0 && (
            <div
              className="card"
              role="status"
              style={{
                margin: "0 16px 10px",
                padding: 12,
                display: "flex",
                flexWrap: "wrap",
                gap: 10,
                alignItems: "center",
                borderLeft: "4px solid var(--terracotta)",
              }}
            >
              <span style={{ flex: 1 }}>
                <strong>
                  {unreadOrders.length}{" "}
                  {unreadOrders.length === 1 ? "pedido nuevo" : "pedidos nuevos"}
                </strong>
                <small style={{ display: "block" }}>Sin abrir en este dispositivo</small>
              </span>
              <button className="btn btn-primary" onClick={() => openOrder(unreadOrders[0])}>
                Abrir el más reciente →
              </button>
              {unreadOrders.length > 1 && (
                <button
                  className="btn"
                  onClick={() => {
                    setSection("pedidos");
                    setOrderSeed({ q: "", filter: "new", n: Date.now() });
                  }}
                >
                  Ver nuevos
                </button>
              )}
            </div>
          )}

          <div className="admin-scroll" ref={contentRef}>
            {isAdmin && orderFeed.error && (
              <p className="card" role="alert" style={{ padding: 16 }}>
                {orderFeed.error}
              </p>
            )}
            {isAdmin && orderFeed.incompleteWork && (
              <div className="card" role="status" style={{ padding: 16 }}>
                <p>
                  Hay más pedidos activos o por cobrar pendientes de cargar. Los contadores y las
                  listas todavía son parciales.
                </p>
                <button className="btn" onClick={orderFeed.loadMoreWork}>
                  Cargar más pedidos pendientes
                </button>
              </div>
            )}
            <PreorderInbox
              visible={section === "solicitudes"}
              expanded={section === "solicitudes"}
              onCountChange={setPreorderCount}
              onNewOrder={() => setManualOpenNonce((n) => n + 1)}
            />
            {error && (
              <div
                className="card"
                style={{
                  padding: "12px 16px",
                  flex: "none",
                  background: "var(--cream-alt)",
                  fontSize: 13,
                  color: "var(--terracotta)",
                }}
              >
                <IconLabel name="alert" size={13}>
                  {error}
                </IconLabel>
              </div>
            )}
            {invoiceSync.failed && (
              <div
                className="card"
                role="status"
                style={{
                  padding: "12px 16px",
                  flex: "none",
                  fontSize: 13,
                  color: "var(--terracotta)",
                }}
              >
                No pudimos actualizar algunas facturas desde Stripe. Volveremos a intentarlo
                automáticamente.
              </div>
            )}
            {!ready ? (
              <div style={{ display: "grid", placeItems: "center", padding: 30 }}>
                <div className="spinner" />
              </div>
            ) : (
              <>
                {section === "hoy" ? (
                  <HoyTab
                    orders={orders}
                    go={setSection}
                    preorderCount={preorderCount}
                    onOpen={openOrder}
                    onOpenOrder={openOrderId}
                  />
                ) : section === "pedidos" ? (
                  <>
                    <OrdersList
                      orders={orders}
                      unread={newOrderState.unread}
                      onOpen={openOrder}
                      seed={orderSeed}
                    />
                    <div className="card" style={{ padding: 16 }}>
                      <p>
                        Los pedidos activos y por cobrar se consultan sin límite de antigüedad. El
                        historial cerrado se carga por páginas.
                      </p>
                      {orderFeed.hasMoreHistory ? (
                        <button
                          className="btn"
                          disabled={orderFeed.historyBusy}
                          onClick={() => void orderFeed.loadHistory()}
                        >
                          {orderFeed.historyBusy ? "Cargando…" : "Cargar 100 pedidos anteriores"}
                        </button>
                      ) : (
                        <small>Fin del historial cargado.</small>
                      )}
                    </div>
                  </>
                ) : section === "produccion" ? (
                  <ProductionTab onOpenOrder={openOrderId} />
                ) : section === "costos" ? (
                  <AccountingWorkspace costsOnly />
                ) : section === "solicitudes" ? null : section === "ventas" ? (
                  <>
                    <div className="card" role="status" style={{ padding: 16 }}>
                      <p>
                        {orderFeed.hasMoreHistory || orderFeed.incompleteWork
                          ? "Vista parcial: las cifras y el CSV incluyen únicamente los pedidos cargados. Amplía el historial para revisar ventas anteriores."
                          : "Historial cargado completo. Las cifras corresponden a los pedidos gestionados en este panel."}
                      </p>
                      {orderFeed.hasMoreHistory && (
                        <button
                          className="btn"
                          disabled={orderFeed.historyBusy}
                          onClick={() => void orderFeed.loadHistory()}
                        >
                          {orderFeed.historyBusy ? "Cargando…" : "Cargar 100 pedidos anteriores"}
                        </button>
                      )}
                    </div>
                    <WebsiteSales
                      orders={realOrders}
                      onOpen={(order) => openOrder(order, "pago")}
                    />
                  </>
                ) : section === "pagos" ? (
                  <PendingPayments
                    orders={operationalOrders}
                    onVerify={verifyPayment}
                    onOpen={(order) => openOrder(order, "pago")}
                  />
                ) : section === "disponibilidad" ? (
                  <>
                    <div id="disponibilidad" className="today-availability">
                      <LaSemana orders={orders} onSave={saveConfig} />
                    </div>
                    <DeliveryScheduleSettings onSave={saveConfig} />
                  </>
                ) : section === "productos" ? (
                  <ProductosTab actions={productActions} canPrice={isAdmin} />
                ) : section === "pagina" ? (
                  <PaginaTab textActions={textActions} onSaveConfig={productActions.saveConfig} />
                ) : section === "promos" ? (
                  <PromosTab
                    couponActions={couponActions}
                    onSend={sendBroadcast}
                    canPrice={isAdmin}
                  />
                ) : section === "negocio" ? (
                  <NegocioTab onSave={productActions.saveConfig} />
                ) : section === "equipo" ? (
                  <EquipoTab actions={teamActions} meUid={user?.uid ?? ""} />
                ) : section === "whatsapp" ? (
                  <WhatsAppInbox
                    orders={orders}
                    onOpenOrder={openOrderId}
                    orderWorkspaceOpen={!!selectedOrderId}
                  />
                ) : section === "correos" ? (
                  <CorreosTab actions={correosActions} />
                ) : section === "registro" ? (
                  <RegistroTab actions={auditActions} />
                ) : (
                  <>
                    {orderFeed.hasMoreHistory && (
                      <div className="card" style={{ padding: 16 }}>
                        <p>
                          Las fichas y sus importes reflejan los pedidos cargados. Amplía el
                          historial para incluir compras anteriores.
                        </p>
                        <button
                          className="btn"
                          disabled={orderFeed.historyBusy}
                          onClick={() => void orderFeed.loadHistory()}
                        >
                          {orderFeed.historyBusy ? "Cargando…" : "Cargar más historial de clientes"}
                        </button>
                      </div>
                    )}
                    <CustomersWorkspace
                      onOpen={openOrder}
                      orders={orders}
                      badgeActions={badgeActions}
                      metaActions={customerMetaActions}
                      accountActions={accountActions}
                      seed={customerSeed}
                    />
                  </>
                )}
              </>
            )}
          </div>

          {isAdmin && (
            <NuevoPedidoForm
              showTrigger={false}
              onCreate={createManualOrder}
              autoOpen={manualOpenNonce}
              orders={orders}
              onCreated={openOrderId}
            />
          )}
          {isAdmin && selectedOrderId && (
            <OrderWorkspace
              key={`${user?.uid}:${selectedOrderId}`}
              orderId={selectedOrderId}
              initialTab={selectedOrderTab}
              onReturnToConversation={
                section === "whatsapp" ? () => setSelectedOrderId(null) : undefined
              }
              onViewed={newOrderState.markSeen}
              actions={orderActions}
              onVerify={verifyPayment}
              onClose={() => setSelectedOrderId(null)}
            />
          )}
          <AdminBar
            nav={nav}
            section={section}
            activeGroup={activeGroup}
            badgeOf={groupBadge}
            onPick={setSection}
          />
        </div>
      </div>
    </>
  );
}

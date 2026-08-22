"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { collection, doc, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { CATALOG_BY_ID, STATUS_LABELS, buildCatalog, hasWholesalePrice, lineTotalCents, missingWholesale, priceLabel, smallestStep, snapQtyAdmin, statusActionIcon, statusActionLabel, wholesaleById, wholesaleView } from "@/lib/catalog";
import { priceWarnings } from "@/lib/priceWarnings";
import { describeItems, fmtCents, fmtCentsShort, fmtQty, fmtQtyUnit, formatAddress, formatOrderDate, mapsUrl, parseQty, toDateInput } from "@/lib/format";
import { uploadImage, uploadReceipt } from "@/lib/uploadImage";
import { waLink } from "@/lib/whatsapp";
import { formatPhoneDisplay, formatPhoneInput, telHref } from "@/lib/phone";
import PushToggle from "@/components/portal/PushToggle";
import SectionLabel from "@/components/ui/SectionLabel";
import HelpTip from "@/components/ui/HelpTip";
import Icon, { IconLabel, type IconName } from "@/components/ui/Icon";
import AdminBar from "@/components/admin/AdminBar";
import PanelTour from "@/components/admin/PanelTour";
import SiteMediaConfig from "@/components/admin/SiteMediaConfig";
import TextosTab, { type TextActions } from "@/components/admin/TextosTab";
import EquipoTab, { type TeamRole } from "@/components/admin/EquipoTab";
import RegistroTab from "@/components/admin/RegistroTab";
import { useStoreConfig } from "@/components/useStoreConfig";
import { DEFAULT_DELIVERY_FEE_CENTS, STRIPE_FIXED_CENTS, STRIPE_PCT, totalStripeFeeCents } from "@/lib/fees";
import { DEFAULT_INVOICE_DAYS, invoiceBlocker, invoiceDaysFrom } from "@/lib/invoice";
import type { Coupon, CouponType, Expense, Fulfillment, Order, Product, ProductUnit } from "@/lib/types";
import { AUTO_BADGE_IDS, autoBadgesFor, BUILTIN_BADGES, mergeBadges, slugifyBadge, type Badge } from "@/lib/badges";
import type { CustomerMeta } from "@/app/api/admin/customer-meta/route";
import type { DeletableUser } from "@/app/api/admin/team/route";
import DeleteAccountBlock, { type DeleteAccountActions } from "@/components/admin/DeleteAccountBlock";
import EditarPedido from "@/components/admin/EditarPedido";
import QtyStepper from "@/components/ui/QtyStepper";
import Sheet from "@/components/ui/Sheet";
import { isAccountId, MANUAL_USER_ID } from "@/lib/userDelete";
import { contactKeyOf, customerKeyOf, isManualKey } from "@/lib/customerKey";
import { porCobrar } from "@/lib/porCobrar";
import { normalizarBloqueadas } from "@/lib/agenda";
import AgendaSemana from "@/components/admin/AgendaSemana";
import { useZelleProofAdmin } from "@/components/admin/useZelleProofAdmin";
import { fichasRapidas, buscarFichas, direccionCorta, type FichaRapida } from "@/lib/clienteConocido";
import type { TeamMember } from "@/app/api/admin/team/route";
import type { AuditRow } from "@/app/api/admin/audit/route";
import type { PayoutRow, PayoutsResponse } from "@/app/api/admin/payouts/route";
import type { InviteRow } from "@/app/api/admin/invites/route";

const PAY_LABEL: Record<string, string> = {
  apple: "Apple Pay",
  google: "Google Pay",
  card: "Tarjeta",
  zelle: "Zelle",
  cash: "Efectivo",
  other: "Otro",
};

const DAY = 24 * 60 * 60 * 1000;

type Section = "hoy" | "pedidos" | "pagos" | "ventas" | "gastos" | "catalogo" | "textos" | "cupones" | "clientes" | "equipo" | "anuncio" | "registro";
/**
 * The nav, as a bottom bar.
 *
 * The panel is run one-handed from a phone in a bakery, so the four things
 * touched every day sit where the thumb already is, and everything else lives
 * behind "Más" — reached in two taps instead of costing a row of screen all
 * day. Order matters: it's the order of a shift (what's due today → the queue →
 * the money).
 */
const NAV: { key: string; label: string; icon: IconName; sections: { key: Section; label: string }[] }[] = [
  { key: "hoy", label: "Hoy", icon: "clock", sections: [{ key: "hoy", label: "Hoy" }] },
  { key: "pedidos", label: "Pedidos", icon: "box", sections: [{ key: "pedidos", label: "Pedidos" }] },
  {
    key: "ventas",
    label: "Ventas",
    icon: "card",
    sections: [
      { key: "pagos", label: "Pagos" },
      { key: "ventas", label: "Ventas" },
      { key: "gastos", label: "Gastos" },
      { key: "cupones", label: "Cupones" },
    ],
  },
  {
    key: "mas",
    label: "Más",
    icon: "dots",
    sections: [
      { key: "catalogo", label: "Catálogo" },
      { key: "textos", label: "Textos" },
      { key: "clientes", label: "Clientes" },
      { key: "equipo", label: "Equipo" },
      { key: "anuncio", label: "Anuncio" },
      { key: "registro", label: "Registro" },
    ],
  },
];

/** Which bar item owns a section. */
const GROUP_OF: Record<Section, string> = Object.fromEntries(
  NAV.flatMap((g) => g.sections.map((s) => [s.key, g.key]))
) as Record<Section, string>;

/** What an editor may open: content and catalog, nothing about orders or money. */
const EDITOR_SECTIONS = new Set<Section>(["catalogo", "textos", "anuncio"]);

/**
 * The bar an actual role gets. An editor only has three sections, so they become
 * the bar itself — burying three items under "Más" would be absurd.
 */
function navFor(editor: boolean) {
  if (!editor) return NAV;
  return [
    { key: "catalogo", label: "Catálogo", icon: "store" as IconName, sections: [{ key: "catalogo" as Section, label: "Catálogo" }] },
    { key: "textos", label: "Textos", icon: "edit" as IconName, sections: [{ key: "textos" as Section, label: "Textos" }] },
    { key: "anuncio", label: "Anuncio", icon: "bell" as IconName, sections: [{ key: "anuncio" as Section, label: "Anuncio" }] },
  ];
}

// Orientation shown at the top of each section: a one-line "what this is" plus a
// "?" with a fuller explanation. Keeps the panel self-explanatory for the team.
const SECTION_INFO: Record<Section, { title: string; desc: string; help: string }> = {
  hoy: {
    title: "Hoy",
    desc: "Tu resumen del día: qué hornear, qué cobrar y qué coordinar.",
    help: "Es el tablero para arrancar el día. Los cuadros de arriba te llevan a lo que necesita acción (Zelle por verificar, pedidos por coordinar). Abajo tienes la lista de horneada del día y los pedidos de hoy.",
  },
  pedidos: {
    title: "Pedidos",
    desc: "Todos los pedidos: avanza el estado, confirma fechas y carga los manuales.",
    help: "Cada pedido se avanza con el botón grande (Empezar a hornear → Listo → Entregado). Con “Gestionar” confirmas la fecha, dejas una nota interna, reembolsas o cancelas. Con “+ Pedido manual” cargas los pedidos de Instagram o boca a boca.",
  },
  pagos: {
    title: "Pagos",
    desc: "Verifica los pagos por Zelle mirando el comprobante.",
    help: "Zelle es una transferencia manual, así que la confirmas tú: aquí ves el comprobante que subió el cliente y, si el dinero llegó, tocas “Marcar como pagado”. Los pagos con tarjeta se confirman solos.",
  },
  ventas: {
    title: "Ventas",
    desc: "Cuánto vendiste, qué se vende más y el detalle por período.",
    help: "Los cuadros muestran los ingresos por período (hoy, 7 y 30 días, total). La analítica te da el ticket promedio, los más vendidos y el desglose por método de pago. En “Depósitos” ves cuánto dinero te está por depositar Stripe en el banco y cuándo. Puedes descargar todo en CSV para tu contabilidad.",
  },
  gastos: {
    title: "Gastos",
    desc: "Carga los gastos para ver tu ganancia neta real.",
    help: "Ingresos menos gastos = ganancia neta. Registra cada gasto con su categoría (y una foto de la factura si quieres). El cuadro “Este mes” te muestra la ganancia neta al instante. También exportas en CSV.",
  },
  cupones: {
    title: "Cupones",
    desc: "Crea códigos de descuento para el checkout.",
    help: "Un cupón puede ser % de descuento, monto fijo en $ o envío gratis. Puedes ponerle un mínimo de compra, un límite de usos y una fecha de vencimiento. Después lo pausas, reactivas o borras cuando quieras.",
  },
  catalogo: {
    title: "Catálogo",
    desc: "Edita productos y precios, y los ajustes del negocio.",
    help: "Cambia el precio, la foto o la disponibilidad de cada producto (se aplica al instante en la tienda). En “Ajustes del negocio” configuras Zelle, los puntos de retiro, el costo de envío, el tope de docenas por día y el mensaje que se ve con la tienda cerrada.",
  },
  textos: {
    title: "Textos de la página",
    desc: "Cambia lo que dice la página, en español y en inglés.",
    help: "Aquí editas las palabras de la portada, las preguntas frecuentes, la tienda, el formulario de pre-order y el bloque del newsletter — en los dos idiomas. Guardas y se ve al instante, sin esperar a nada. En gris ves el texto original: si dejas un campo igual que el original, o lo vacías, el cambio se borra y vuelve el de siempre. Los textos del checkout y de los pagos NO están aquí: van atados al cobro y se cambian por código a propósito, para que una palabra suelta no confunda una compra de verdad.",
  },
  clientes: {
    title: "Clientes",
    desc: "Fichas de tus clientes con badges, notas y contacto.",
    help: "Cada ficha muestra cuánto compró, sus badges y su historial. Los badges “Nuevo” y “Frecuente” se asignan solos; el resto los pones tú con un toque. Puedes dejar notas internas, corregir sus datos a mano y escribirle por WhatsApp.",
  },
  equipo: {
    title: "Equipo",
    desc: "Quién puede entrar al panel y quién reparte.",
    help: "Hay tres roles. Admin: ve y cambia todo (pedidos, pagos, precios, cupones, clientes) — dáselo solo a alguien de máxima confianza. Repartidor: ve los pedidos que tiene que entregar y las direcciones, pero no los pagos ni los precios. Cliente: es una persona común que compra, no ve nada del panel. Para sumar a alguien buscala por email (tiene que haber entrado a la app al menos una vez). Todo cambio de rol queda registrado con tu nombre en el Registro de actividad.",
  },
  anuncio: {
    title: "Anuncio",
    desc: "Manda un email a todos los suscriptores de una vez.",
    help: "Escribes un asunto y un mensaje y se envía por email a toda la lista de suscriptores (por ejemplo, para avisar una horneada nueva). Te pide confirmación antes de mandarlo.",
  },
  registro: {
    title: "Registro de actividad",
    desc: "Qué se hizo en el panel, quién lo hizo y cuándo.",
    help: "Cada acción importante del panel (marcar un pago, cancelar o reembolsar un pedido, cambiar un precio, borrar un cupón, cambiar un rol) deja una línea aquí con el nombre de quien la hizo. Las marcadas con un triángulo de aviso son las que conviene mirar dos veces, como marcar pagado un pedido sin comprobante. El registro no se puede editar ni borrar: ni tú ni nadie, es a prueba de arrepentimientos.",
  },
};

/** Dropdown under the global search box: matching orders + customers. */
function GlobalSearchResults({ orders, query: rawQ, onPickOrder, onPickCustomer }: {
  orders: Order[];
  query: string;
  onPickOrder: (o: Order) => void;
  onPickCustomer: (nameOrEmail: string) => void;
}) {
  const q = rawQ.trim().toLowerCase();
  const matchedOrders = orders
    .filter(
      (o) =>
        o.orderNum.toLowerCase().includes(q) ||
        (o.customerName || "").toLowerCase().includes(q) ||
        (o.customerEmail || "").toLowerCase().includes(q)
    )
    .slice(0, 5);
  // Distinct customers (by email or name) among the matches.
  const customerKeys = new Map<string, string>();
  for (const o of orders) {
    const label = o.customerName || o.customerEmail;
    if (!label) continue;
    if ((o.customerName || "").toLowerCase().includes(q) || (o.customerEmail || "").toLowerCase().includes(q)) {
      const key = (o.customerEmail || o.customerName).toLowerCase();
      if (!customerKeys.has(key)) customerKeys.set(key, label);
      if (customerKeys.size >= 4) break;
    }
  }
  const customers = [...customerKeys.values()];
  const empty = matchedOrders.length === 0 && customers.length === 0;

  const rowStyle: React.CSSProperties = {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    width: "100%",
    textAlign: "left",
    padding: "9px 12px",
    fontSize: 12.5,
    background: "transparent",
    border: 0,
    borderTop: "1px solid rgb(var(--ink-rgb) / .07)",
    cursor: "pointer",
  };

  return (
    <div
      className="card"
      style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, right: 0, zIndex: 50, padding: "4px 0", maxHeight: 300, overflowY: "auto", boxShadow: "0 10px 34px rgb(var(--ink-rgb) / .18)" }}
    >
      {empty ? (
        <div style={{ padding: "10px 12px", fontSize: 12.5, color: "var(--text-faint)" }}>Sin resultados para “{rawQ.trim()}”.</div>
      ) : (
        <>
          {matchedOrders.map((o) => (
            <button key={o.id} onClick={() => onPickOrder(o)} style={{ ...rowStyle, borderTop: "none" }}>
              <span style={{ fontWeight: 700 }}>
                {o.orderNum} · {o.customerName || "—"}
              </span>
              <span style={{ color: "var(--text-faint)", flex: "none" }}>
                {o.cancelledAt ? "cancelado" : STATUS_LABELS[o.status].toLowerCase()} · {fmtCents(o.totalCents)}
              </span>
            </button>
          ))}
          {customers.map((c) => (
            <button key={c} onClick={() => onPickCustomer(c)} style={rowStyle}>
              <IconLabel name="user" size={13}><span style={{ fontWeight: 700 }}>{c}</span></IconLabel>
              <span style={{ color: "var(--text-faint)", flex: "none" }}>ver ficha →</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}

/** Orientation header shown at the top of every section's content. */
function TabIntro({ section }: { section: Section }) {
  const info = SECTION_INFO[section];
  return (
    <div style={{ flex: "none", marginBottom: 2 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
        <span className="display" style={{ fontSize: 19, lineHeight: 1.1 }}>{info.title}</span>
        <HelpTip text={info.help} align="left" />
      </div>
      <div style={{ fontSize: 12.5, color: "var(--text-faint)", marginTop: 3, lineHeight: 1.45 }}>{info.desc}</div>
    </div>
  );
}

export default function AdminPage() {
  const { user, profile, loading, isAdmin, isEditor, isStaff, getToken } = useAuth();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  // Editors land on the only domain they have: the catalog.
  const [section, setSection] = useState<Section>("hoy");
  // Global search (jump to an order/customer from anywhere) + seeds that pre-fill
  // the per-tab search boxes when a result is picked. `n` is a nonce so picking
  // the same result twice still re-triggers the effect.
  const [gq, setGq] = useState("");
  const [orderSeed, setOrderSeed] = useState<{ q: string; n: number } | null>(null);
  const [customerSeed, setCustomerSeed] = useState<{ q: string; n: number } | null>(null);
  // Bumped by the floating "＋" button to jump to Pedidos with the manual form open.
  const [manualOpenNonce, setManualOpenNonce] = useState(0);

  useEffect(() => {
    if (!loading && profile && !isStaff) router.replace("/app");
  }, [loading, profile, isStaff, router]);

  // An editor has no business reading orders — and the Firestore rules would
  // reject the listener anyway, so it must not even be opened for them.
  useEffect(() => {
    if (isEditor) {
      setSection((s) => (EDITOR_SECTIONS.has(s) ? s : "catalogo"));
      setReady(true);
    }
  }, [isEditor]);

  /**
   * Enlace directo desde la Ayuda: /app/admin?s=catalogo abre esa sección.
   *
   * Se lee de `window` y no con `useSearchParams` para no tener que envolver la
   * pantalla entera en <Suspense>. Y va en un efecto, no en el estado inicial,
   * porque el servidor no ve la query: inicializar desde ella daría un primer
   * pintado distinto al del HTML.
   *
   * Depende de `isEditor` para correr DESPUÉS del efecto de arriba, que manda a
   * un editor a Catálogo. Así un enlace a una sección que su rol no abre no lo
   * deja en una pantalla vacía: se queda donde le corresponde.
   */
  useEffect(() => {
    const pedida = new URLSearchParams(window.location.search).get("s") as Section | null;
    if (!pedida || !(pedida in GROUP_OF)) return;
    if (isEditor && !EDITOR_SECTIONS.has(pedida)) return;
    setSection(pedida);
  }, [isEditor]);

  useEffect(() => {
    if (!user || !isAdmin) return;
    // Server-side order + cap keeps reads bounded as volume grows (createdAt is
    // auto-indexed). Client re-sort is a no-op safety net.
    const q = query(collection(db, "orders"), orderBy("createdAt", "desc"), limit(400));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }))
          .sort((a, b) => b.createdAt - a.createdAt);
        setOrders(list);
        setError("");
        setReady(true);
      },
      (err) => {
        console.error("[admin] orders listener failed", err);
        setError("No pudimos cargar los pedidos. Revisa tu conexión y recarga.");
        setReady(true);
      }
    );
    return unsub;
  }, [user, isAdmin]);

  if (loading || (profile && !isStaff)) {
    return <div style={{ flex: 1, display: "grid", placeItems: "center" }}><div className="spinner" /></div>;
  }

  async function advance(o: Order) {
    const token = await getToken();
    if (!token) return;
    await fetch("/api/orders/advance", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId: o.id }),
    });
  }

  async function verifyPayment(o: Order) {
    const token = await getToken();
    if (!token) return;
    await fetch("/api/orders/verify-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId: o.id }),
    });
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

  async function listExpenses(): Promise<Expense[]> {
    const token = await getToken();
    if (!token) return [];
    const res = await fetch("/api/admin/expenses", { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return [];
    return (await res.json()).expenses as Expense[];
  }
  async function addExpense(patch: Record<string, unknown>): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch("/api/admin/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(patch),
    });
    return res.ok;
  }
  async function deleteExpense(id: string): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(`/api/admin/expenses?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok;
  }
  const expenseActions = { list: listExpenses, add: addExpense, remove: deleteExpense };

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

  async function sendBroadcast(subject: string, message: string): Promise<{ sent: number; total: number } | null> {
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
    if (!token) return [];
    const res = await fetch("/api/admin/coupons", { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return [];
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
    return res.ok;
  }
  async function deleteCoupon(code: string): Promise<boolean> {
    const token = await getToken();
    if (!token) return false;
    const res = await fetch(`/api/admin/coupons?code=${encodeURIComponent(code)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok;
  }
  const couponActions = { list: listCoupons, save: saveCoupon, remove: deleteCoupon };

  // Customer badges (custom, on top of the builtin set) + per-customer meta.
  async function listBadges(): Promise<Badge[]> {
    const token = await getToken();
    if (!token) return [];
    const res = await fetch("/api/admin/badges", { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return [];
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
    if (!token) return [];
    const res = await fetch("/api/admin/customer-meta", { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return [];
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
    if (!res.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : "No se pudo cargar el equipo.");
    return { team: (data.team ?? []) as TeamMember[], results: (data.results ?? []) as TeamMember[] };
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
  // Los textos de la página. Guardar y restaurar pasan por la API porque la
  // colección `config` es de escritura sólo desde el servidor (firestore.rules).
  const textActions: TextActions = {
    list: async () => {
      const token = await getToken();
      if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch("/api/admin/texts", { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : "No se pudieron cargar los textos.");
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
      return typeof data.error === "string" && data.error ? data.error : "No se pudieron guardar los textos.";
    },
    reset: async () => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página y prueba de nuevo.";
      const res = await fetch("/api/admin/texts", { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return null;
      return typeof data.error === "string" && data.error ? data.error : "No se pudieron restaurar los textos.";
    },
  };

  const inviteActions = {
    list: async () => {
      const token = await getToken();
      if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
      const res = await fetch("/api/admin/invites", { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : "No se pudieron cargar las invitaciones.");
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
      return typeof data.error === "string" && data.error ? data.error : "No se pudo enviar la invitación.";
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
  const teamActions = { list: listTeam, setRole: setTeamRole, account: accountActions, invites: inviteActions };

  async function listAudit(onlyFlagged: boolean): Promise<{ entries: AuditRow[]; truncated: boolean }> {
    const token = await getToken();
    if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
    const res = await fetch(`/api/admin/audit?limit=150${onlyFlagged ? "&flagged=1" : ""}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : "No se pudo cargar el registro.");
    return { entries: (data.entries ?? []) as AuditRow[], truncated: data.truncated === true };
  }
  const auditActions = { list: listAudit };

  /** Stripe deposits (read-only). Throws so a failure never reads as "no deposits". */
  async function listPayouts(): Promise<PayoutsResponse> {
    const token = await getToken();
    if (!token) throw new Error("No pudimos verificar tu sesión. Recarga la página.");
    const res = await fetch("/api/admin/payouts", { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : "No se pudieron cargar los depósitos.");
    return data as PayoutsResponse;
  }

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
    if (!res.ok) return typeof data.error === "string" && data.error ? data.error : "No se pudo guardar.";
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
  const orderActions = {
    advance: (o: Order) => advance(o),
    saveNote: (o: Order, note: string) => orderAction("/api/orders/note", o.id, { note }),
    cancel: (o: Order) => orderAction("/api/orders/cancel", o.id),
    refund: (o: Order, amountCents?: number) => orderAction("/api/orders/refund", o.id, amountCents != null ? { amountCents } : undefined),
    confirmDate: (o: Order, date: string) => orderAction("/api/orders/confirm-date", o.id, { date }),
    invoice: async (o: Order) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
      const res = await fetch("/api/admin/orders/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: o.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return typeof data.error === "string" && data.error ? data.error : "Stripe no pudo mandar la factura.";
      return null;
    },
    payment: (payload: Record<string, unknown>) => postAdmin("/api/admin/orders/payment", payload),
    setStatus: (o: Order, status: number) => postAdmin("/api/admin/orders/status", { orderId: o.id, status }),
    edit: async (payload: Record<string, unknown>) => {
      const token = await getToken();
      if (!token) return "No pudimos verificar tu sesión. Recarga la página.";
      const res = await fetch("/api/admin/orders/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return typeof data.error === "string" && data.error ? data.error : "No se pudo guardar el pedido.";
      return null;
    },
  };

  // Attention counters for the tab badges.
  const zellePendingCount = orders.filter((o) => o.paymentMethod === "zelle" && o.paymentStatus === "pending" && !o.cancelledAt).length;
  const toCoordinateCount = orders.filter((o) => o.status < 4 && !o.cancelledAt && !o.confirmedDate).length;

  const sectionBadge = (s: Section) => (s === "pedidos" ? toCoordinateCount : s === "pagos" ? zellePendingCount : 0);
  // The bar an editor sees is a different shape, so every lookup goes through it.
  const nav = navFor(isEditor);
  // "Más" opens a list of the sections you touch now and then. A list can show
  // each one's one-line description; five pills squeezed into a phone can't.
  const [moreOpen, setMoreOpen] = useState(false);
  const groupBadge = (key: string) =>
    nav.find((g) => g.key === key)?.sections.reduce((n, s) => n + sectionBadge(s.key), 0) ?? 0;
  const activeGroup = isEditor ? section : GROUP_OF[section];
  const groupMeta = nav.find((g) => g.key === activeGroup) ?? nav[0];

  return (
    <>
      {user && <PanelTour role={isEditor ? "editor" : "admin"} uid={user.uid} />}
      <div style={{ padding: "14px 20px 8px", display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
        <div>
          <SectionLabel>Panel</SectionLabel>
          <div className="display" style={{ fontSize: 24, lineHeight: 1, marginTop: 3 }}>
            {groupMeta.label}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
          <Link href="/app/ayuda" style={{ fontSize: 13, fontWeight: 700, color: "var(--text-faint)", textDecoration: "none" }}>
            ? Ayuda
          </Link>
          <Link href="/app" className="serif-italic" style={{ fontSize: 14.5, color: "var(--terracotta)" }}>
            ver tienda →
          </Link>
        </div>
      </div>

      {/* Global search — find an order or customer from any tab. Editors have
          access to neither, so it isn't shown to them. */}
      {!isEditor && (
      <div style={{ position: "relative", margin: "0 20px 10px", flex: "none" }}>
        <input
          className="field"
          placeholder="Buscar pedido o cliente (nº, nombre o email)…"
          value={gq}
          onChange={(e) => setGq(e.target.value)}
          style={{ width: "100%", fontSize: 13 }}
        />
        {gq.trim().length >= 2 && (
          <GlobalSearchResults
            orders={orders}
            query={gq}
            onPickOrder={(o) => {
              setSection("pedidos");
              setOrderSeed({ q: o.orderNum, n: Date.now() });
              setGq("");
            }}
            onPickCustomer={(c) => {
              setSection("clientes");
              setCustomerSeed({ q: c, n: Date.now() });
              setGq("");
            }}
          />
        )}
      </div>
      )}

      {/* Sub-sections of the active bar item (hidden when there's only one) */}
      {groupMeta.sections.length > 1 && (
        <div style={{ display: "flex", gap: 4, margin: "0 20px 12px", background: "var(--cream-alt)", borderRadius: 999, padding: 4, flex: "none" }}>
          {groupMeta.sections.map((s) => {
            const b = sectionBadge(s.key);
            const on = section === s.key;
            return (
              <button
                key={s.key}
                onClick={() => setSection(s.key)}
                className="btn"
                style={{
                  flex: 1,
                  padding: "9px 8px",
                  fontSize: 12.5,
                  fontWeight: 700,
                  borderRadius: 999,
                  background: on ? "#fff" : "transparent",
                  color: on ? "var(--terracotta)" : "var(--text-faint)",
                  boxShadow: on ? "var(--card-shadow)" : "none",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                {s.label}
                {b ? (
                  <span style={{ background: "var(--terracotta)", color: "#fff", borderRadius: 999, fontSize: 10, fontWeight: 700, minWidth: 15, height: 15, padding: "0 5px", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{b}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}

      <div style={{ padding: "12px 20px 20px", flex: 1, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
        {error && (
          <div className="card" style={{ padding: "12px 16px", flex: "none", background: "var(--cream-alt)", fontSize: 13, color: "var(--terracotta)" }}>
            <IconLabel name="alert" size={13}>{error}</IconLabel>
          </div>
        )}
        {!ready ? (
          <div style={{ display: "grid", placeItems: "center", padding: 30 }}><div className="spinner" /></div>
        ) : (
          <>
            <TabIntro section={section} />
            {section === "hoy" ? (
              <HoyTab orders={orders} go={setSection} />
            ) : section === "pedidos" ? (
              <>
                <NuevoPedidoForm onCreate={createManualOrder} autoOpen={manualOpenNonce} orders={orders} />
                <HorneadaTab orders={orders} actions={orderActions} seed={orderSeed} />
              </>
            ) : section === "pagos" ? (
              <PagosTab orders={orders} onVerify={verifyPayment} />
            ) : section === "ventas" ? (
              <VentasTab orders={orders} loadPayouts={listPayouts} />
            ) : section === "gastos" ? (
              <GastosTab orders={orders} actions={expenseActions} />
            ) : section === "cupones" ? (
              <CuponesTab actions={couponActions} />
            ) : section === "catalogo" ? (
              <CatalogoTab actions={productActions} canPrice={isAdmin} orders={orders} />
            ) : section === "textos" ? (
              <TextosTab actions={textActions} />
            ) : section === "anuncio" ? (
              <AnuncioTab onSend={sendBroadcast} />
            ) : section === "equipo" ? (
              <EquipoTab actions={teamActions} meUid={user?.uid ?? ""} />
            ) : section === "registro" ? (
              <RegistroTab actions={auditActions} />
            ) : (
              <ClientesTab orders={orders} badgeActions={badgeActions} metaActions={customerMetaActions} accountActions={accountActions} seed={customerSeed} />
            )}
          </>
        )}
      </div>

      {/* Floating "new manual order" — reachable from any tab (never for editors,
          who don't touch orders at all). */}
      {ready && !isEditor && (
        <button
          onClick={() => {
            setSection("pedidos");
            setManualOpenNonce(Date.now());
          }}
          aria-label="Nuevo pedido manual"
          title="Nuevo pedido manual"
          style={{
            position: "fixed",
            right: 18,
            // Clear of the bottom bar (and the phone's home indicator).
            bottom: "calc(74px + env(safe-area-inset-bottom))",
            zIndex: 45,
            width: 54,
            height: 54,
            borderRadius: "50%",
            border: 0,
            background: "var(--terracotta)",
            color: "#fff",
            fontSize: 28,
            lineHeight: 1,
            fontWeight: 700,
            cursor: "pointer",
            boxShadow: "0 8px 24px rgb(var(--accent-rgb) / .45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          ＋
        </button>
      )}

      <AdminBar
        nav={nav}
        section={section}
        activeGroup={activeGroup}
        moreOpen={moreOpen}
        badgeOf={groupBadge}
        titleOf={(k) => SECTION_INFO[k].title}
        descOf={(k) => SECTION_INFO[k].desc}
        onPick={(sec) => {
          setMoreOpen(false);
          setSection(sec);
        }}
        onToggleMore={() => setMoreOpen((v) => !v)}
        onCloseMore={() => setMoreOpen(false)}
      />
    </>
  );
}

function bakeTotals(orders: Order[]): { key: string; emoji: string; name: string; qty: number; unit: ProductUnit }[] {
  const map: Record<string, { emoji: string; name: string; qty: number; unit: ProductUnit }> = {};
  for (const o of orders) {
    for (const i of o.items) {
      if (!map[i.productId]) map[i.productId] = { emoji: i.emoji, name: i.name, qty: 0, unit: i.unit };
      map[i.productId].qty += i.qty;
    }
  }
  return Object.entries(map).map(([key, v]) => ({ key, ...v }));
}

// ── Lista de horneada del día (fecha seleccionable + compartir) ──────

/** The date an order actually happens on: the confirmed one, else the requested one. */
const effectiveDate = (o: Order) => o.confirmedDate || o.pickupDate;

function BakeList({ orders }: { orders: Order[] }) {
  const [date, setDate] = useState(() => toDateInput(new Date()));
  const [copied, setCopied] = useState(false);
  const dayOrders = orders.filter((o) => !o.cancelledAt && o.status < 4 && effectiveDate(o) === date);
  const bake = bakeTotals(dayOrders);
  const shareText =
    `🥐 Horneada ${date}\n` +
    (bake.length ? bake.map((b) => `• ${b.name}: ${fmtQtyUnit(b.unit, b.qty)}`).join("\n") : "Sin pedidos") +
    `\n(${dayOrders.length} pedido${dayOrders.length === 1 ? "" : "s"})`;
  const wa = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  function copy() {
    navigator.clipboard?.writeText(shareText).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {}
    );
  }

  return (
    <div className="card" style={{ padding: "12px 16px", flex: "none", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)" }}>Lista de horneada</span>
        <input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} style={{ maxWidth: 150, padding: "6px 8px", fontSize: 12.5 }} />
      </div>
      {bake.length === 0 ? (
        <div style={{ fontSize: 13, color: "var(--text-faint)", textAlign: "center", padding: 8 }}>Nada agendado para esa fecha.</div>
      ) : (
        <>
          {bake.map((b) => (
            <div key={b.key} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
              <span>{b.emoji} {b.name}</span>
              <b>{fmtQtyUnit(b.unit, b.qty)}</b>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
            <a href={wa} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, background: "#25D366", color: "#fff", padding: "9px 10px", fontSize: 12, fontWeight: 700 }}>
              <IconLabel name="chat" size={14}>Compartir</IconLabel>
            </a>
            <button onClick={copy} className="btn" style={{ flex: 1, background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", padding: "9px 10px", fontSize: 12 }}>
              {copied ? "✓ Copiado" : "Copiar"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ── Hoy (dashboard) ──────────────────────────────────────────────────
function HoyTab({ orders, go }: { orders: Order[]; go: (s: Section) => void }) {
  const today = toDateInput(new Date());
  const live = orders.filter((o) => !o.cancelledAt);
  const todayOrders = live.filter((o) => o.status < 4 && effectiveDate(o) === today);
  const zellePending = live.filter((o) => o.paymentMethod === "zelle" && o.paymentStatus === "pending");
  const toCoordinate = live.filter((o) => o.status < 4 && !o.confirmedDate);
  const todayRevenue = orders
    .filter((o) => o.paymentStatus === "paid" && toDateInput(new Date(o.createdAt)) === today)
    .reduce((a, o) => a + o.totalCents, 0);

  return (
    <>
      <PushToggle />
      <div style={{ display: "flex", gap: 10, flex: "none" }}>
        <Stat value={String(todayOrders.length)} label="Hoy" dark />
        <button onClick={() => go("pagos")} style={{ flex: 1, border: "none", padding: 0, background: "none", cursor: "pointer" }}>
          <Stat value={String(zellePending.length)} label="Zelle" />
        </button>
        <button onClick={() => go("pedidos")} style={{ flex: 1, border: "none", padding: 0, background: "none", cursor: "pointer" }}>
          <Stat value={String(toCoordinate.length)} label="Coordinar" />
        </button>
      </div>

      <div className="card" style={{ padding: "12px 16px", flex: "none", display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 12.5, color: "var(--text-faint)" }}>Ingresos de hoy</span>
        <span className="display" style={{ fontSize: 20, color: "var(--terracotta)" }}>{fmtCents(todayRevenue)}</span>
      </div>

      <BakeList orders={orders} />

      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none" }}>
        Pedidos de hoy
      </div>
      {todayOrders.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13, padding: 16 }}>Sin pedidos para hoy.</div>
      ) : (
        todayOrders.map((o) => (
          <div key={o.id} className="card" style={{ padding: "12px 16px", flex: "none", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>{o.orderNum} · {o.customerName}</div>
              <div style={{ fontSize: 12, color: "var(--text-faint)", marginTop: 2 }}>{describeItems(o.items)} · <Icon name={o.fulfillment === "delivery" ? "truck" : "pin"} size={12} style={{ display: "inline-block", verticalAlign: "-2px" }} /></div>
            </div>
            <div style={{ background: CHIP_BG[o.status], color: CHIP_C[o.status], borderRadius: 999, padding: "4px 10px", fontSize: 10.5, fontWeight: 700 }}>
              {STATUS_LABELS[o.status].toUpperCase()}
            </div>
          </div>
        ))
      )}
    </>
  );
}

// Actions the obrador can run on an order.
interface OrderActions {
  advance: (o: Order) => Promise<void>;
  saveNote: (o: Order, note: string) => Promise<boolean>;
  cancel: (o: Order) => Promise<boolean>;
  refund: (o: Order, amountCents?: number) => Promise<boolean>;
  confirmDate: (o: Order, date: string) => Promise<boolean>;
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

type StatusFilter = "all" | "active" | "coordinar" | "pending" | "sinfactura" | "cancelled";

// ── Manual order (IG / word of mouth), created by the obrador ─────────
const MANUAL_PAY = [
  { v: "cash", l: "Efectivo" },
  { v: "zelle", l: "Zelle" },
  { v: "card", l: "Tarjeta" },
  { v: "other", l: "Otro" },
];

/**
 * El interruptor de la lista de precios de un pedido.
 *
 * Se enciende solo al elegir un cliente cuyo último pedido fue mayorista, así
 * que en la práctica se toca una vez por cliente. Y dice en voz alta lo que
 * casi provoca un error caro: qué productos NO tienen precio mayorista puesto
 * y por lo tanto se le van a cobrar al precio de siempre.
 */
function ListaDePrecios({ wholesale, onChange, sinMayorista }: { wholesale: boolean; onChange: (v: boolean) => void; sinMayorista: Product[] }) {
  return (
    <div
      style={{
        background: wholesale ? "rgb(var(--accent-rgb) / .1)" : "var(--cream-alt)",
        border: `1px solid ${wholesale ? "rgb(var(--accent-rgb) / .35)" : "rgb(var(--ink-rgb) / .1)"}`,
        borderRadius: 12,
        padding: "10px 12px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <div style={{ fontSize: 12.5, minWidth: 0 }}>
          <span style={{ fontWeight: 700, color: wholesale ? "var(--terracotta)" : "var(--ink)" }}>
            {wholesale ? "Precios mayoristas" : "Precios de siempre"}
          </span>
          <HelpTip align="left" text="Los mayoristas (un café, un negocio) pagan la lista mayorista que pones en cada producto, dentro de Catálogo. Al elegir un cliente que ya te compró al por mayor, esto se enciende solo." />
        </div>
        <button
          type="button"
          onClick={() => onChange(!wholesale)}
          className="btn"
          aria-pressed={wholesale}
          style={{
            flex: "none",
            padding: "7px 13px",
            fontSize: 12,
            fontWeight: 700,
            background: wholesale ? "var(--terracotta)" : "#fff",
            color: wholesale ? "#fff" : "rgb(var(--ink-rgb) / .7)",
            border: "1px solid var(--line-strong)",
          }}
        >
          <IconLabel name="store" size={13}>{wholesale ? "Mayorista" : "Poner mayorista"}</IconLabel>
        </button>
      </div>
      {wholesale && sinMayorista.length > 0 && (
        <div style={{ marginTop: 7, fontSize: 11.5, lineHeight: 1.45, color: "var(--terracotta)", fontWeight: 600 }}>
          <IconLabel name="alert" size={12}>
            Sin precio mayorista, van al precio de siempre: {sinMayorista.map((p) => p.nameEs).join(", ")}. Se pone en Catálogo.
          </IconLabel>
        </div>
      )}
    </div>
  );
}

function NuevoPedidoForm({ onCreate, autoOpen, orders = [] }: { onCreate: (payload: Record<string, unknown>) => Promise<string | null>; autoOpen?: number; orders?: Order[] }) {
  const { catalog } = useCart();
  const store = useStoreConfig();
  // A precio mayorista, el catálogo entero se cuenta con la otra lista. No hay
  // una segunda aritmética: es el MISMO producto con otros precios, así que
  // los totales, los escalones y el resumen de abajo siguen siendo el mismo
  // código que en un pedido normal.
  const [wholesale, setWholesale] = useState(false);
  const activos = catalog.filter((p) => p.active !== false);
  const products = wholesale ? activos.map(wholesaleView) : activos;
  const sinMayorista = wholesale ? missingWholesale(activos) : [];
  const today = toDateInput(new Date());

  const [open, setOpen] = useState(false);
  // The floating "＋" bumps `autoOpen` to land here with the form expanded.
  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  // Existing-customer quick fill: typing a name, phone or email that matches a
  // known customer (from recent orders) offers to auto-complete the contact.
  const [custQ, setCustQ] = useState("");
  // Todo lo que ya sabemos de quien pidió antes: contacto, lista de precios y
  // dirección. Sale de los pedidos que esta pantalla ya tiene cargados, así que
  // no cuesta una consulta más. La lógica vive en clienteConocido.ts, aparte,
  // para poder probarla.
  const fichas = useMemo(() => fichasRapidas(orders), [orders]);
  const custMatches = useMemo(() => buscarFichas(fichas, custQ), [custQ, fichas]);
  const [autorrellenado, setAutorrellenado] = useState("");

  /**
   * Elegir a un cliente conocido trae TODO lo suyo, no sólo el nombre.
   *
   * Su lista de precios: si su último pedido fue mayorista, éste arranca
   * mayorista, y así la marca hay que ponerla una vez y no en cada pedido.
   *
   * Y su dirección, que es lo que de verdad se escribía una y otra vez. Viene
   * de la última vez que pidió a domicilio, aunque desde entonces haya venido a
   * recoger. Se rellena siempre, incluso si este pedido arranca como retiro:
   * así, si acaba siendo delivery, ya está puesta. Y se puede corregir a mano,
   * porque la gente se muda.
   */
  function pickCustomer(c: FichaRapida) {
    setName(c.name);
    setPhone(c.phone);
    setEmail(c.email);
    setCustQ("");
    setWholesale(c.wholesale);
    setFulfillment(c.fulfillment);
    // Lo que se le cobró la última vez de envío: para un mayorista, el viaje a
    // su local cuesta lo mismo esta semana que la pasada.
    setEnvio(c.deliveryFeeCents !== null ? String(c.deliveryFeeCents / 100) : "");
    if (c.address) {
      setAddr({
        line1: c.address.line1 ?? "",
        line2: c.address.line2 ?? "",
        city: c.address.city ?? "",
        zip: c.address.zip ?? "",
        instructions: c.address.instructions ?? "",
      });
    }
    // Que se sepa que lo puso la aplicación y no tú: una dirección que aparece
    // sola sin decir de dónde salió es una dirección que nadie se cree.
    setAutorrellenado(c.address ? "Traído de su último pedido, dirección incluida." : "Traído de su último pedido.");
  }

  const [qty, setQty] = useState<Record<string, number>>({});
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [addr, setAddr] = useState({ line1: "", line2: "", city: "New York", zip: "", instructions: "" });
  // El envío de un mayorista se escribe: depende de dónde esté. En dólares,
  // como se teclea; a centavos sólo al mandarlo.
  const [envio, setEnvio] = useState("");
  // El comprobante de Zelle, en espera. No se puede subir todavía: va a una
  // carpeta con el número del pedido, y el pedido aún no existe. Se sube en
  // cuanto se crea, justo abajo en submit().
  const [comprobante, setComprobante] = useState<File | null>(null);
  const { adjuntar } = useZelleProofAdmin();
  const [date, setDate] = useState(today);
  const [paid, setPaid] = useState(false);
  const [method, setMethod] = useState("cash");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const itemsCents = products.reduce((a, p) => a + lineTotalCents(p, qty[p.id] || 0), 0);
  // El envío que se va a cobrar. A un mayorista a domicilio, el que se escriba
  // —la tarifa plana de la casa es para el cliente del barrio, no para alguien
  // que puede estar en otro condado—. Vacío cuenta como cero, que es lo que se
  // ve en el total mientras se decide.
  const envioAMano = wholesale && fulfillment === "delivery";
  const envioCents = Math.max(0, Math.round((Number(envio.replace(",", ".")) || 0) * 100));
  const fee = fulfillment === "delivery" ? (envioAMano ? envioCents : store.deliveryFeeCents) : 0;
  const total = itemsCents + fee;
  const hasItems = itemsCents > 0;


  function reset() {
    setName(""); setPhone(""); setEmail(""); setQty({}); setFulfillment("pickup");
    setAddr({ line1: "", line2: "", city: "New York", zip: "", instructions: "" });
    setDate(today); setPaid(false); setMethod("cash"); setNotes(""); setWholesale(false); setAutorrellenado(""); setEnvio(""); setComprobante(null);
  }

  async function submit() {
    setMsg("");
    if (!name.trim()) { setMsg("Falta el nombre."); return; }
    if (!hasItems) { setMsg("Agrega al menos un producto."); return; }
    if (fulfillment === "delivery" && (!addr.line1.trim() || !addr.city.trim() || !addr.zip.trim())) {
      setMsg("Para delivery: calle, ciudad y código postal."); return;
    }
    setBusy(true);
    try {
      const nuevoId = await onCreate({
        customerName: name.trim(),
        customerPhone: phone.trim() || null,
        customerEmail: email.trim() || null,
        items: products.filter((p) => (qty[p.id] || 0) > 0).map((p) => ({ productId: p.id, qty: qty[p.id] })),
        fulfillment,
        date,
        address: fulfillment === "delivery" ? addr : null,
        paid,
        paymentMethod: method,
        wholesale,
        ...(envioAMano ? { deliveryFeeCents: envioCents } : {}),
        notes: notes.trim() || null,
      });
      if (!nuevoId) {
        setMsg("No se pudo crear. Prueba de nuevo.");
        return;
      }
      // El comprobante, ya con el pedido creado. Si falla la subida el pedido
      // NO se deshace: ya está cargado y es lo que importa. Se avisa para que
      // se pueda reintentar desde la tarjeta del pedido.
      if (comprobante && method === "zelle") {
        try {
          await adjuntar(nuevoId, comprobante);
        } catch (e) {
          setMsg(`Pedido creado, pero el comprobante no subió: ${(e as Error).message}`);
          reset();
          return;
        }
      }
      setMsg("✓ Pedido creado");
      reset();
      setTimeout(() => { setMsg(""); setOpen(false); }, 1200);
    } finally {
      setBusy(false);
    }
  }

  /**
   * El formulario vive en un pop-up y no desplegado dentro de la pestaña.
   *
   * Desplegado empujaba la lista de pedidos hacia abajo, así que cargar uno
   * nuevo te hacía perder de vista los que ya tenías; y en un teléfono el botón
   * de crear quedaba a un scroll largo del primer campo. Dentro del Sheet, el
   * formulario ocupa la pantalla, el botón de crear vive fijo en la barra de
   * abajo y al cerrar la lista sigue donde estaba.
   */
  return (
    <>
      <button onClick={() => setOpen(true)} className="btn btn-terracotta" style={{ flex: "none", padding: 13, fontSize: 14 }}>
        <IconLabel name="plus" size={15}>Pedido manual (IG / boca)</IconLabel>
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Pedido manual"
        subtitle="Los que llegan por fuera de la app: Instagram, WhatsApp, boca a boca."
        footer={
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 700, fontSize: 15 }}>
              <span>Total{fee > 0 ? " (con envío)" : ""}</span>
              <span style={{ color: "var(--terracotta)" }}>{fmtCents(total)}</span>
            </div>
            {msg && <div style={{ fontSize: 13, color: msg.startsWith("✓") ? "#2e7d32" : "var(--terracotta)", fontWeight: 700 }}>{msg}</div>}
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => setOpen(false)} className="btn" style={{ flex: 1, padding: 13, fontSize: 13, background: "#fff", border: "1px solid var(--line-strong)", color: "var(--text-faint)", fontWeight: 700 }}>
                Cancelar
              </button>
              <button onClick={submit} className="btn btn-terracotta" disabled={busy || !name.trim() || !hasItems} style={{ flex: 2, padding: 13, fontSize: 14, opacity: busy || !name.trim() || !hasItems ? 0.5 : 1 }}>
                {busy ? "Creando…" : "Crear pedido"}
              </button>
            </div>
          </div>
        }
      >
    <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>

      <input className="field" value={name} onChange={(e) => { setName(e.target.value); setCustQ(e.target.value); setAutorrellenado(""); }} placeholder="Nombre del cliente *" />
      {/* type="tel" saca el teclado numérico en el móvil, y formatPhoneInput
          pone los paréntesis solo — pero deja en paz un @usuario de Instagram,
          que en este campo es un contacto tan válido como un número. */}
      <input
        className="field"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        value={phone}
        onChange={(e) => { const v = formatPhoneInput(e.target.value); setPhone(v); setCustQ(v); setAutorrellenado(""); }}
        placeholder="Teléfono / @IG (opcional)"
      />
      <input className="field" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setCustQ(e.target.value); setAutorrellenado(""); }} placeholder="Email (opcional — recibe avisos)" />
      {custMatches.length > 0 && (
        <div className="card" style={{ padding: "6px 0", border: "1px solid rgb(var(--accent-rgb) / .3)" }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--terracotta)", padding: "3px 12px 5px" }}>
            ¿Cliente existente?
          </div>
          {custMatches.map((c, i) => (
            <button
              key={`${c.email || c.phone || c.name}-${i}`}
              onClick={() => pickCustomer(c)}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 12px", fontSize: 12.5, background: "transparent", border: 0, borderTop: "1px solid rgb(var(--ink-rgb) / .06)", cursor: "pointer" }}
            >
              <span style={{ fontWeight: 700 }}>{c.name || "—"}</span>
              <span style={{ color: "var(--text-faint)" }}>
                {c.email ? ` · ${c.email}` : ""}{c.phone ? ` · ${formatPhoneDisplay(c.phone)}` : ""}
              </span>
              {/* La dirección, a la vista antes de tocar: es lo que más se
                  agradece que se rellene solo y lo que peor sienta si se
                  rellena mal. */}
              {c.address && (
                <span style={{ display: "block", marginTop: 2, fontSize: 11.5, color: "var(--terracotta)", fontWeight: 600 }}>
                  <IconLabel name="pin" size={11}>{direccionCorta(c.address)}</IconLabel>
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {autorrellenado && (
        <div style={{ fontSize: 12, color: "var(--terracotta)", fontWeight: 600, marginTop: -3 }}>
          <IconLabel name="check" size={12}>{autorrellenado}</IconLabel>
        </div>
      )}

      {/* La lista de precios de ESTE pedido. Va arriba de los productos y no
          escondida abajo porque cambia todos los números que hay debajo: verla
          después de haber cargado el pedido es verla tarde. */}
      <ListaDePrecios wholesale={wholesale} onChange={setWholesale} sinMayorista={sinMayorista} />

      <SectionLabel>Productos</SectionLabel>
      {products.map((p) => (
        <div key={p.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ fontSize: 13.5, flex: 1, minWidth: 0 }}>{p.emoji} {p.nameEs} <span style={{ color: "var(--text-faint)", fontSize: 12 }}>· {fmtCents(p.priceCents)}</span></div>
          {/* Tocando el número sale el teclado: treinta docenas son treinta
              toques con los botones, y eso en un pedido mayorista es absurdo. */}
          <QtyStepper
            qty={qty[p.id] || 0}
            onChange={(n) => { setQty((q) => ({ ...q, [p.id]: n })); }}
            step={smallestStep(p)}
            snap={(n) => snapQtyAdmin(p, n)}
            stepDown={(q, st) => snapQtyAdmin(p, Math.max(0, q - st))}
            name={p.nameEs}
          />
        </div>
      ))}

      <div style={{ display: "flex", gap: 8 }}>
        {(["pickup", "delivery"] as const).map((f) => (
          <button key={f} onClick={() => setFulfillment(f)} className="btn" style={{ flex: 1, padding: 10, fontSize: 12.5, fontWeight: 700, background: fulfillment === f ? "var(--ink)" : "#fff", color: fulfillment === f ? "var(--cream)" : "rgb(var(--ink-rgb) / .7)", border: "1px solid var(--line-strong)" }}>
            <IconLabel name={f === "pickup" ? "pin" : "truck"} size={14}>{f === "pickup" ? "Pickup" : "Delivery"}</IconLabel>
          </button>
        ))}
      </div>

      {fulfillment === "delivery" && (
        <>
          <input className="field" value={addr.line1} onChange={(e) => setAddr((a) => ({ ...a, line1: e.target.value }))} placeholder="Calle y número *" />
          <input className="field" value={addr.line2} onChange={(e) => setAddr((a) => ({ ...a, line2: e.target.value }))} placeholder="Depto / piso (opcional)" />
          <div style={{ display: "flex", gap: 8 }}>
            <input className="field" value={addr.city} onChange={(e) => setAddr((a) => ({ ...a, city: e.target.value }))} placeholder="Ciudad *" style={{ flex: 2 }} />
            <input className="field" value={addr.zip} onChange={(e) => setAddr((a) => ({ ...a, zip: e.target.value }))} placeholder="ZIP *" style={{ flex: 1 }} />
          </div>
          <input className="field" value={addr.instructions} onChange={(e) => setAddr((a) => ({ ...a, instructions: e.target.value }))} placeholder="Indicaciones (opcional)" />

          {/* A un mayorista el envío se le pone a mano: la tarifa plana de la
              casa es para el cliente del barrio, y un mayorista puede estar a
              diez cuadras o en otro condado. */}
          {envioAMano ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-faint)", flex: "none" }}>Envío $</span>
              <input
                className="field"
                type="text"
                inputMode="decimal"
                value={envio}
                onChange={(e) => setEnvio(e.target.value)}
                placeholder="0.00"
                style={{ flex: 1 }}
                aria-label="Costo del envío para este mayorista"
              />
              <HelpTip align="right" text="El envío de un mayorista depende de dónde esté, así que lo pones tú. Si eliges un cliente que ya pidió antes, viene puesto lo que le cobraste la última vez. Déjalo en 0 si no le cobras el viaje." />
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "var(--text-faint)" }}>
              Envío: {fmtCents(store.deliveryFeeCents)} (la tarifa de la casa)
            </div>
          )}
        </>
      )}

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-faint)" }}>Fecha</span>
        <input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} style={{ flex: 1 }} />
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button onClick={() => setPaid((v) => !v)} className="btn" style={{ padding: "10px 14px", fontSize: 12.5, fontWeight: 700, background: paid ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .1)", color: paid ? "#fff" : "var(--text-faint)" }}>
          {paid ? "✓ Cobrado" : "A cobrar"}
        </button>
        <select className="field" value={method} onChange={(e) => setMethod(e.target.value)} style={{ flex: 1 }}>
          {MANUAL_PAY.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
        </select>
        <HelpTip align="right" text="Marca “✓ Cobrado” solo si ya te pagaron. Si no, déjalo en “A cobrar” y lo cobras después. El método (efectivo/Zelle/tarjeta/otro) es cómo te pagaron o van a pagar." />
      </div>

      {/* El comprobante del Zelle, aquí y no después: quien carga un pedido de
          Instagram tiene la captura delante en ese momento. Si se deja para
          luego, la prueba de que te pagaron se queda en un chat. */}
      {method === "zelle" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <label
            className="btn"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              minHeight: 44,
              padding: "11px 14px",
              fontSize: 13,
              fontWeight: 700,
              background: "#fff",
              border: "1px solid var(--line-strong)",
              color: comprobante ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .7)",
              cursor: "pointer",
            }}
          >
            <input
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => setComprobante(e.target.files?.[0] ?? null)}
            />
            <IconLabel name={comprobante ? "check" : "paperclip"} size={15}>
              {comprobante ? comprobante.name.slice(0, 28) : "Adjuntar comprobante del Zelle"}
            </IconLabel>
          </label>
          {comprobante && (
            <button
              type="button"
              onClick={() => setComprobante(null)}
              style={{ background: "none", border: 0, padding: "6px 0", fontSize: 12, color: "var(--text-faint)", textAlign: "left", cursor: "pointer" }}
            >
              Quitar el comprobante
            </button>
          )}
        </div>
      )}

      <input className="field" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Nota (ej. pedido por IG @...)" />

    </div>
      </Sheet>
    </>
  );
}

// ── Horneada (baking queue) ──────────────────────────────────────────
function HorneadaTab({ orders, actions, seed }: { orders: Order[]; actions: OrderActions; seed?: { q: string; n: number } | null }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");

  // Global search picked an order → pre-fill this tab's search with it.
  useEffect(() => {
    if (seed) {
      setSearch(seed.q);
      setFilter("all");
    }
  }, [seed]);

  const activeOrders = orders.filter((o) => o.status < 4 && !o.cancelledAt);
  const dozens = Math.ceil(activeOrders.reduce((a, o) => a + (o.dozens || 0), 0));
  const pendingPay = orders.filter((o) => o.paymentStatus === "pending" && !o.cancelledAt).length;

  const q = search.trim().toLowerCase();
  const shown = orders.filter((o) => {
    if (filter === "active" && (o.status >= 4 || o.cancelledAt)) return false;
    if (filter === "coordinar" && (o.status >= 4 || o.cancelledAt || o.confirmedDate)) return false;
    if (filter === "pending" && (o.paymentStatus !== "pending" || o.cancelledAt)) return false;
    // "Sin factura": lo que está entregado o en marcha, sin cobrar y sin
    // factura mandada. Es la lista de a quién le tienes que pedir el dinero.
    if (filter === "sinfactura" && (!o.wholesale || o.stripeInvoiceId || o.paymentStatus === "paid" || o.cancelledAt)) return false;
    if (filter === "cancelled" && !o.cancelledAt) return false;
    if (!q) return true;
    return (
      o.orderNum.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      o.customerEmail.toLowerCase().includes(q)
    );
  });

  const FILTERS: { key: StatusFilter; label: string }[] = [
    { key: "all", label: "Todos" },
    { key: "active", label: "Activos" },
    { key: "coordinar", label: "Por coordinar" },
    { key: "pending", label: "Pago pend." },
    { key: "sinfactura", label: "Sin factura" },
    { key: "cancelled", label: "Cancelados" },
  ];

  return (
    <>
      <div style={{ display: "flex", gap: 10, flex: "none" }}>
        <Stat value={String(activeOrders.length)} label="Activos" dark />
        <Stat value={String(dozens)} label="Docenas" />
        <Stat value={String(pendingPay)} label="Pagos pend." />
      </div>

      <input
        className="field"
        placeholder="Buscar por nº pedido, nombre o email…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={{ flex: "none" }}
      />
      <div style={{ display: "flex", gap: 6, flex: "none", flexWrap: "wrap" }}>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className="btn"
            style={{
              padding: "6px 12px",
              fontSize: 12,
              fontWeight: 700,
              borderRadius: 999,
              background: filter === f.key ? "var(--terracotta)" : "#fff",
              color: filter === f.key ? "#fff" : "var(--text-faint)",
              border: "1px solid rgb(var(--ink-rgb) / .15)",
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13.5, padding: 24 }}>
          {orders.length === 0 ? "Todavía no hay pedidos." : "Ningún pedido coincide."}
        </div>
      ) : (
        <div className="admin-2col">
          {shown.map((o) => <AdminOrderCard key={o.id} order={o} actions={actions} />)}
        </div>
      )}
    </>
  );
}

// Build a CSV of every order for accounting/export.
function ordersToCsv(orders: Order[]): string {
  const esc = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["Pedido", "Fecha", "Cliente", "Email", "Items", "Total USD", "Pago", "Estado pago", "Entrega", "Estado"];
  const rows = orders.map((o) => [
    o.orderNum,
    new Date(o.createdAt).toISOString(),
    o.customerName,
    o.customerEmail,
    describeItems(o.items),
    (o.totalCents / 100).toFixed(2),
    o.paymentMethod,
    o.paymentStatus,
    o.fulfillment,
    STATUS_LABELS[o.status],
  ]);
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

function downloadCsv(orders: Order[]) {
  const blob = new Blob(["﻿" + ordersToCsv(orders)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `not-a-croissant-ventas-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Ventas (revenue by period + product analytics) ───────────────────
type AnalyticsWindow = 7 | 30 | 0; // days; 0 = all time

function VentasTab({ orders, loadPayouts }: { orders: Order[]; loadPayouts: () => Promise<PayoutsResponse> }) {
  const now = Date.now();
  const paid = useMemo(() => orders.filter((o) => o.paymentStatus === "paid"), [orders]);
  const [win, setWin] = useState<AnalyticsWindow>(30);

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const sum = (sinceMs: number) =>
    paid.filter((o) => o.createdAt >= sinceMs).reduce((a, o) => a + o.totalCents, 0);
  const count = (sinceMs: number) => paid.filter((o) => o.createdAt >= sinceMs).length;

  const periods = [
    { label: "Hoy", since: startOfToday.getTime() },
    { label: "7 días", since: now - 7 * DAY },
    { label: "30 días", since: now - 30 * DAY },
    { label: "Total", since: 0 },
  ];

  // El dinero que te deben, abierto por montones. Ver porCobrar.ts: la cifra
  // de antes sumaba pedidos CANCELADOS y te mandaba a la pestaña Pagos, donde
  // sólo están los Zelle — así que no cuadraba con nada que pudieras mirar.
  const deuda = useMemo(() => porCobrar(orders), [orders]);

  // Analytics over the selected window: best-sellers, AOV, payment mix.
  const analytics = useMemo(() => {
    const since = win === 0 ? 0 : now - win * DAY;
    const scoped = paid.filter((o) => !o.cancelledAt && o.createdAt >= since);
    const revenue = scoped.reduce((a, o) => a + o.totalCents, 0);
    const aov = scoped.length ? Math.round(revenue / scoped.length) : 0;

    const byProduct: Record<string, { name: string; emoji: string; units: number; cents: number }> = {};
    let itemsRevenue = 0;
    for (const o of scoped) {
      for (const it of o.items ?? []) {
        const k = it.productId || it.name;
        if (!byProduct[k]) byProduct[k] = { name: it.name, emoji: it.emoji, units: 0, cents: 0 };
        byProduct[k].units += it.qty;
        byProduct[k].cents += it.lineTotalCents;
        itemsRevenue += it.lineTotalCents;
      }
    }
    const products = Object.values(byProduct).sort((a, b) => b.cents - a.cents);

    const byPay: Record<string, number> = {};
    for (const o of scoped) byPay[o.paymentMethod] = (byPay[o.paymentMethod] ?? 0) + o.totalCents;
    const payments = Object.entries(byPay).sort((a, b) => b[1] - a[1]);

    // What Stripe keeps on the card sales of this window (Zelle/cash pay none).
    const fees = totalStripeFeeCents(scoped);

    return { revenue, aov, orders: scoped.length, products, itemsRevenue, payments, fees };
  }, [paid, win, now]);

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, flex: "none" }}>
        {periods.map((p) => (
          <div key={p.label} className="card" style={{ padding: 14, borderRadius: 16, flex: "none" }}>
            <div className="display" style={{ fontSize: 22, color: "var(--terracotta)" }}>{fmtCentsShort(sum(p.since))}</div>
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginTop: 2 }}>
              {p.label} · {count(p.since)} {count(p.since) === 1 ? "pago" : "pagos"}
            </div>
          </div>
        ))}
      </div>

      {deuda.totalCents > 0 && (
        <div className="card" style={{ padding: "12px 16px", flex: "none", background: "var(--cream-alt)", fontSize: 13 }}>
          <div>
            <Icon name="clock" size={13} style={{ display: "inline-block", verticalAlign: "-2px", marginRight: 5 }} />
            <b>{fmtCents(deuda.totalCents)}</b> sin cobrar todavía.
          </div>
          {/* Abierto por montones, y no una cifra sola, porque una cifra sola
              no se puede comprobar: hay que poder ver de dónde sale cada peso
              y qué hay que hacer con él. */}
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 5 }}>
            {deuda.montones.map((m) => (
              <div key={m.etiqueta} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5 }}>
                <span style={{ color: "rgb(var(--ink-rgb) / .75)", minWidth: 0 }}>
                  {m.etiqueta} <span style={{ color: "var(--text-faint)" }}>· {m.pedidos} {m.pedidos === 1 ? "pedido" : "pedidos"}{m.accion ? ` · ${m.accion}` : ""}</span>
                </span>
                <span style={{ fontWeight: 700, flex: "none" }}>{fmtCents(m.cents)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Analytics ── */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flex: "none", marginTop: 4 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><SectionLabel>Analítica</SectionLabel><HelpTip align="left" text="Elige el período (7 días, 30 días o todo) para ver el ticket promedio, los productos más vendidos y el desglose por método de pago." /></span>
        <div style={{ display: "flex", gap: 4, background: "var(--cream-alt)", borderRadius: 999, padding: 3 }}>
          {([[7, "7d"], [30, "30d"], [0, "Todo"]] as [AnalyticsWindow, string][]).map(([w, lbl]) => (
            <button
              key={w}
              onClick={() => setWin(w)}
              className="btn"
              style={{ padding: "5px 12px", fontSize: 11.5, fontWeight: 700, borderRadius: 999, background: win === w ? "#fff" : "transparent", color: win === w ? "var(--terracotta)" : "var(--text-faint)", boxShadow: win === w ? "var(--card-shadow)" : "none" }}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, flex: "none" }}>
        <div className="card" style={{ padding: 14, borderRadius: 16, flex: "none" }}>
          <div className="display" style={{ fontSize: 20, color: "var(--ink)" }}>{fmtCents(analytics.aov)}</div>
          <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginTop: 2 }}>Ticket promedio</div>
        </div>
        <div className="card" style={{ padding: 14, borderRadius: 16, flex: "none" }}>
          <div className="display" style={{ fontSize: 20, color: "var(--ink)" }}>{analytics.orders}</div>
          <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginTop: 2 }}>Pedidos pagados</div>
        </div>
      </div>

      {/* Revenue is what customers paid; this is what survives Stripe's cut. */}
      {analytics.revenue > 0 && (
        <div className="card" style={{ padding: "12px 16px", flex: "none", display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "rgb(var(--ink-rgb) / .7)" }}>Cobrado en el período</span>
            <span style={{ fontWeight: 700 }}>{fmtCents(analytics.revenue)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "rgb(var(--ink-rgb) / .7)", display: "inline-flex", alignItems: "center", gap: 6 }}>
              Comisión de tarjeta
              <HelpTip text={`Stripe se queda ${STRIPE_PCT}% + ${STRIPE_FIXED_CENTS}¢ de cada cobro con tarjeta y te deposita el resto. Los pagos por Zelle o en efectivo no pagan comisión.`} />
            </span>
            <span style={{ fontWeight: 700 }}>− {fmtCents(analytics.fees)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, borderTop: "1px dashed rgb(var(--ink-rgb) / .25)", paddingTop: 6 }}>
            <span>Te entra al banco</span>
            <span style={{ color: "var(--terracotta)" }}>{fmtCents(analytics.revenue - analytics.fees)}</span>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Antes de tus gastos — la ganancia neta está en Gastos.</div>
        </div>
      )}

      <DepositosCard load={loadPayouts} />

      {/* Best-sellers */}
      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none", marginTop: 4 }}>
        Más vendidos
      </div>
      {analytics.products.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13, padding: 16 }}>Sin ventas en este período.</div>
      ) : (
        <div className="card" style={{ padding: "6px 14px", flex: "none" }}>
          {analytics.products.map((p, i) => {
            const pct = analytics.itemsRevenue ? Math.round((p.cents / analytics.itemsRevenue) * 100) : 0;
            return (
              <div key={p.name} style={{ padding: "10px 0", borderTop: i === 0 ? "none" : "1px solid rgb(var(--ink-rgb) / .08)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 13.5 }}>
                  <span style={{ fontWeight: 700 }}>{p.emoji} {p.name}</span>
                  <span style={{ fontWeight: 700, color: "var(--terracotta)" }}>{fmtCents(p.cents)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 5, gap: 10 }}>
                  <div style={{ flex: 1, height: 6, borderRadius: 999, background: "var(--cream-alt)", overflow: "hidden" }}>
                    <div style={{ width: `${pct}%`, height: "100%", background: "var(--terracotta)", borderRadius: 999 }} />
                  </div>
                  <span style={{ fontSize: 11, color: "var(--text-faint)", fontWeight: 700, minWidth: 78, textAlign: "right" }}>
                    {p.units} u · {pct}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Payment method breakdown */}
      {analytics.payments.length > 0 && (
        <>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none", marginTop: 4 }}>
            Por método de pago
          </div>
          <div className="card" style={{ padding: "6px 14px", flex: "none" }}>
            {analytics.payments.map(([method, cents], i) => (
              <div key={method} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "9px 0", borderTop: i === 0 ? "none" : "1px solid rgb(var(--ink-rgb) / .08)" }}>
                <span>{PAY_LABEL[method as Order["paymentMethod"]] ?? method}</span>
                <span style={{ fontWeight: 700 }}>{fmtCents(cents)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <button
        onClick={() => downloadCsv(orders)}
        className="btn"
        disabled={orders.length === 0}
        style={{ flex: "none", background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", padding: 12, fontSize: 13, fontWeight: 700, marginTop: 4 }}
      >
        <IconLabel name="download" size={14}>Descargar ventas (CSV)</IconLabel>
      </button>
      <HelpTip align="right" text="Baja una planilla con todos los pagos (fecha, cliente, ítems, total, método) para tu contabilidad o Excel." />

      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none" }}>
        Pagos recientes
      </div>
      {paid.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13.5, padding: 20 }}>
          Todavía no hay pagos confirmados.
        </div>
      ) : (
        paid.slice(0, 25).map((o) => (
          <div key={o.id} className="card" style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flex: "none" }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>{o.orderNum} · {o.customerName}</div>
              <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 2 }}>
                {formatOrderDate(o.createdAt)} · {PAY_LABEL[o.paymentMethod] ?? o.paymentMethod}
              </div>
            </div>
            <div style={{ fontWeight: 700, color: "var(--terracotta)" }}>{fmtCents(o.totalCents)}</div>
          </div>
        ))
      )}
    </>
  );
}

// ── Gastos (business expenses + monthly net) ─────────────────────────
const EXPENSE_CATEGORIES = ["Ingredientes", "Insumos", "Delivery", "Local", "Servicios", "Otros"];

function expensesToCsv(expenses: Expense[]): string {
  const esc = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["Fecha", "Categoría", "Monto USD", "Nota", "Factura"];
  const rows = expenses.map((e) => [
    e.date,
    e.category,
    (e.amountCents / 100).toFixed(2),
    e.note ?? "",
    e.receiptUrl ?? "",
  ]);
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

function downloadExpensesCsv(expenses: Expense[]) {
  const blob = new Blob(["﻿" + expensesToCsv(expenses)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `not-a-croissant-gastos-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

interface ExpenseActions {
  list: () => Promise<Expense[]>;
  add: (patch: Record<string, unknown>) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
}

/** Stripe payout status → what actually happened, in plain Spanish. */
const PAYOUT_STATE: Record<string, { label: string; color: string }> = {
  paid: { label: "Depositado", color: "#4a7c59" },
  in_transit: { label: "En camino al banco", color: "#8a6a52" },
  pending: { label: "Programado", color: "#8a6a52" },
  canceled: { label: "Cancelado", color: "var(--text-faint)" },
  failed: { label: "Falló", color: "#b00020" },
};

/**
 * Stripe deposits: what's on the way to the bank and what already landed. The
 * bank account isn't connected to the app — this is Stripe's side of the wire,
 * which is where the money sits between a customer paying and the transfer.
 */
function DepositosCard({ load }: { load: () => Promise<PayoutsResponse> }) {
  const [data, setData] = useState<PayoutsResponse | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      setData(await load());
    } catch (e) {
      setErr((e as Error).message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Next deposit = the most recent one that hasn't landed yet.
  const next = data?.payouts.find((p) => p.status === "pending" || p.status === "in_transit") ?? null;
  const history = data?.payouts.filter((p) => p !== next) ?? [];

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flex: "none", marginTop: 4 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <SectionLabel>Depósitos</SectionLabel>
          <HelpTip align="left" text="Cuando un cliente paga con tarjeta, el dinero queda unos días en Stripe y después se deposita sola en la cuenta del banco. Aquí ves lo que está por caer y lo que ya cayó. El banco no está conectado a la web: esto es lo que informa Stripe." />
        </span>
        <button onClick={() => void reload()} className="btn" disabled={loading} style={{ padding: "5px 12px", fontSize: 11.5, fontWeight: 700, borderRadius: 999, background: "#fff", border: "1px solid var(--line)", color: "var(--terracotta)" }}>
          {loading ? "Cargando…" : "Actualizar"}
        </button>
      </div>

      {err ? (
        <div className="card" style={{ padding: "12px 16px", flex: "none", fontSize: 13, color: "#b00020" }}>
          {err}
        </div>
      ) : loading && !data ? (
        <div className="card" style={{ padding: "12px 16px", flex: "none", fontSize: 13, color: "var(--text-faint)" }}>
          Consultando a Stripe…
        </div>
      ) : !data?.configured ? (
        <div className="card" style={{ padding: "12px 16px", flex: "none", fontSize: 13, background: "var(--cream-alt)" }}>
          Todavía no podemos leer los depósitos.{data?.reason ? ` ${data.reason}` : ""} Cuando la cuenta de Stripe esté activa, aquí vas a ver cuánto te depositan y cuándo.
        </div>
      ) : (
        <>
          <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 8 }}>
            {next ? (
              <>
                <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)" }}>Próximo depósito</div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                  <span className="display" style={{ fontSize: 24, color: "var(--terracotta)" }}>{fmtCents(next.amountCents)}</span>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>llega el {formatOrderDate(next.arrivalAt)}</span>
                </div>
              </>
            ) : (
              <div style={{ fontSize: 13, color: "rgb(var(--ink-rgb) / .7)" }}>No hay ningún depósito en camino ahora mismo.</div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, borderTop: "1px dashed rgb(var(--ink-rgb) / .2)", paddingTop: 8 }}>
              <span style={{ color: "rgb(var(--ink-rgb) / .7)", display: "inline-flex", alignItems: "center", gap: 6 }}>
                Listo para depositar
                <HelpTip text="Dinero ya cobrada y liberada, esperando el próximo depósito automático." />
              </span>
              <span style={{ fontWeight: 700 }}>{fmtCents(data.availableCents)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
              <span style={{ color: "rgb(var(--ink-rgb) / .7)", display: "inline-flex", alignItems: "center", gap: 6 }}>
                En tránsito en Stripe
                <HelpTip text="Cobros de estos días que Stripe todavía está liberando (suele tardar un par de días hábiles)." />
              </span>
              <span style={{ fontWeight: 700 }}>{fmtCents(data.pendingCents)}</span>
            </div>
            {data.schedule && (
              <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Stripe deposita {data.schedule}.</div>
            )}
          </div>

          {history.length > 0 && (
            <div className="card" style={{ padding: "6px 14px", flex: "none" }}>
              {history.map((p, i) => (
                <PayoutLine key={p.id} p={p} first={i === 0} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

function PayoutLine({ p, first }: { p: PayoutRow; first: boolean }) {
  const state = PAYOUT_STATE[p.status] ?? { label: p.status, color: "var(--text-faint)" };
  return (
    <div style={{ padding: "10px 0", borderTop: first ? "none" : "1px solid rgb(var(--ink-rgb) / .08)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 13.5 }}>
        <span style={{ fontWeight: 700 }}>{fmtCents(p.amountCents)}</span>
        <span style={{ fontSize: 12, fontWeight: 700, color: state.color }}>{state.label}</span>
      </div>
      <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 2 }}>
        {formatOrderDate(p.arrivalAt)}
        {p.failureMessage ? ` · ${p.failureMessage}` : ""}
      </div>
    </div>
  );
}

function GastosTab({ orders, actions }: { orders: Order[]; actions: ExpenseActions }) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [receiptName, setReceiptName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function onReceipt(f: File | null) {
    if (!f) return;
    setUploading(true);
    setUploadErr("");
    try {
      const ext = (f.name.split(".").pop() || (f.type === "application/pdf" ? "pdf" : "jpg")).toLowerCase().replace(/[^a-z0-9]/g, "");
      const path = `expense-receipts/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const url = await uploadReceipt(path, f);
      setReceiptUrl(url);
      setReceiptName(f.name);
    } catch (e) {
      setUploadErr((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const monthKey = todayStr.slice(0, 7);
  const [date, setDate] = useState(todayStr);

  async function reload() {
    setLoading(true);
    try {
      setExpenses(await actions.list());
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const pagadosMes = orders.filter((o) => o.paymentStatus === "paid" && o.createdAt >= monthStart);
  const ingresosMes = pagadosMes.reduce((a, o) => a + o.totalCents, 0);
  // Stripe keeps its cut before depositing, so it never reaches the expense
  // list — subtract it here or the net profit reads higher than the bank.
  const comisionMes = totalStripeFeeCents(pagadosMes);
  const gastosMes = expenses.filter((e) => e.date?.startsWith(monthKey)).reduce((a, e) => a + e.amountCents, 0);
  const neto = ingresosMes - comisionMes - gastosMes;

  async function add() {
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(cents) || cents <= 0) return;
    setBusy(true);
    try {
      const ok = await actions.add({ amountCents: cents, category, note: note.trim() || null, date, receiptUrl });
      if (ok) {
        setAmount("");
        setNote("");
        setReceiptUrl(null);
        setReceiptName("");
        await reload();
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(e: Expense) {
    if (!confirm(`¿Borrar el gasto de ${fmtCents(e.amountCents)} (${e.category})?`)) return;
    if (await actions.remove(e.id)) await reload();
  }

  return (
    <>
      {/* Monthly net summary */}
      <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 8 }}>
        <SectionLabel>Este mes</SectionLabel>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
          <span style={{ color: "rgb(var(--ink-rgb) / .7)" }}>Ingresos</span>
          <span style={{ fontWeight: 700 }}>{fmtCents(ingresosMes)}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
          <span style={{ color: "rgb(var(--ink-rgb) / .7)", display: "inline-flex", alignItems: "center", gap: 6 }}>
            Comisión de tarjeta
            <HelpTip text={`Lo que se queda Stripe por cobrar con tarjeta (${STRIPE_PCT}% + ${STRIPE_FIXED_CENTS}¢ por pago). Nunca lo ves como gasto porque te lo descuentan antes de depositarte: si no se restara aquí, la ganancia se vería más alta de lo que realmente entra al banco. Zelle y efectivo no pagan comisión.`} />
          </span>
          <span style={{ fontWeight: 700 }}>− {fmtCents(comisionMes)}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
          <span style={{ color: "rgb(var(--ink-rgb) / .7)" }}>Gastos</span>
          <span style={{ fontWeight: 700 }}>− {fmtCents(gastosMes)}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16, fontWeight: 700, borderTop: "1px dashed rgb(var(--ink-rgb) / .25)", paddingTop: 8 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Ganancia neta <HelpTip align="right" text="Ingresos del mes menos la comisión de tarjeta y menos los gastos que cargaste. Es lo que de verdad te queda. Si te da en rojo, gastaste más de lo que entró." /></span>
          <span style={{ color: neto >= 0 ? "var(--terracotta)" : "#b00020" }}>{fmtCents(neto)}</span>
        </div>
      </div>

      {/* Add expense */}
      <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
        <SectionLabel>Registrar gasto</SectionLabel>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontWeight: 700, color: "var(--text-faint)" }}>$</span>
            <input className="field" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </div>
          <select className="field" value={category} onChange={(e) => setCategory(e.target.value)} style={{ flex: 1 }}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional): ej. harina + manteca" />

        {/* Invoice / receipt (image or PDF) */}
        <input ref={fileRef} type="file" accept="image/*,application/pdf" style={{ display: "none" }} onChange={(e) => onReceipt(e.target.files?.[0] ?? null)} />
        {receiptUrl ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, background: "var(--cream-alt)", borderRadius: 12, padding: "8px 12px", fontSize: 12.5 }}>
            <IconLabel name="paperclip" size={13}><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{receiptName || "Factura adjunta"}</span></IconLabel>
            <button onClick={() => { setReceiptUrl(null); setReceiptName(""); }} style={{ background: "none", border: "none", color: "var(--terracotta)", fontWeight: 700, cursor: "pointer", flex: "none" }}>Quitar</button>
          </div>
        ) : (
          <>
            <button onClick={() => fileRef.current?.click()} className="btn" disabled={uploading} style={{ background: "#fff", border: "1px dashed var(--line-strong)", color: "rgb(var(--ink-rgb) / .7)", padding: 12, fontSize: 12.5, fontWeight: 700 }}>
              {uploading ? "Subiendo…" : <IconLabel name="paperclip" size={13}>Adjuntar factura (foto o PDF)</IconLabel>}
            </button>
            <HelpTip align="left" text="Opcional: guarda la foto o el PDF de la factura junto al gasto, para tenerlo a mano después." />
          </>
        )}
        {uploadErr && <div style={{ fontSize: 11.5, color: "var(--terracotta)" }}>{uploadErr}</div>}

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <input type="date" className="field" value={date} max={todayStr} onChange={(e) => setDate(e.target.value)} style={{ flex: 1 }} />
          <button onClick={add} className="btn btn-terracotta" disabled={busy || uploading || !amount} style={{ padding: "13px 20px", fontSize: 14 }}>
            {busy ? "..." : "Agregar"}
          </button>
        </div>
      </div>

      {/* List */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flex: "none" }}>
        <SectionLabel>Gastos recientes</SectionLabel>
        {expenses.length > 0 && (
          <button
            onClick={() => downloadExpensesCsv(expenses)}
            className="btn"
            style={{ background: "transparent", border: "none", color: "var(--terracotta)", padding: "4px 6px", fontSize: 12, fontWeight: 700 }}
          >
            <IconLabel name="download" size={13}>CSV</IconLabel>
          </button>
        )}
      </div>
      {loading ? (
        <div style={{ display: "grid", placeItems: "center", padding: 20 }}><div className="spinner" /></div>
      ) : expenses.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13.5, padding: 20 }}>Todavía no cargaste gastos.</div>
      ) : (
        expenses.map((e) => (
          <div key={e.id} className="card" style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flex: "none" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>{fmtCents(e.amountCents)} · {e.category}</div>
              <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {e.date}{e.note ? ` · ${e.note}` : ""}
              </div>
              {e.receiptUrl && (
                <a href={e.receiptUrl} target="_blank" rel="noreferrer" style={{ fontSize: 11.5, color: "var(--terracotta)", fontWeight: 700 }}><IconLabel name="paperclip" size={12}>Ver factura</IconLabel></a>
              )}
            </div>
            <button onClick={() => remove(e)} className="btn" style={{ background: "transparent", color: "var(--text-faint)", padding: 8, fontSize: 13, flex: "none" }} aria-label="Borrar gasto">
              ✕
            </button>
          </div>
        ))
      )}
    </>
  );
}

// ── Pagos (Zelle verification + per-customer) ────────────────────────
function PagosTab({ orders, onVerify }: { orders: Order[]; onVerify: (o: Order) => Promise<void> }) {
  const zellePending = orders.filter((o) => o.paymentMethod === "zelle" && o.paymentStatus === "pending" && !o.cancelledAt);
  return (
    <>
      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none" }}>
        Zelle por verificar {zellePending.length > 0 ? `(${zellePending.length})` : ""}
      </div>
      {zellePending.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13, padding: "14px 20px", flex: "none" }}>
          No hay pagos por Zelle pendientes. ✓
        </div>
      ) : (
        zellePending.map((o) => <ZelleVerifyCard key={o.id} order={o} onVerify={() => onVerify(o)} />)
      )}
    </>
  );
}

// ── Clientes (ficha por cliente) ─────────────────────────────────────
interface CustomerAgg {
  key: string;
  name: string;
  email: string;
  phone: string | null;
  count: number;
  paidCount: number;
  paidCents: number;
  pending: number;
  lastAt: number;
  orders: Order[];
}

interface CouponActions {
  list: () => Promise<Coupon[]>;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
  remove: (code: string) => Promise<boolean>;
}

const COUPON_TYPE_LABEL: Record<CouponType, string> = {
  percent: "% de descuento",
  fixed: "$ de descuento",
  shipping: "Envío gratis",
};

function CuponesTab({ actions }: { actions: CouponActions }) {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);

  // Form state
  const [code, setCode] = useState("");
  const [type, setType] = useState<CouponType>("percent");
  const [value, setValue] = useState("");
  const [minDollars, setMinDollars] = useState("");
  const [expires, setExpires] = useState("");
  const [usageLimit, setUsageLimit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const reload = async () => {
    setLoading(true);
    setCoupons(await actions.list());
    setLoading(false);
  };
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function create() {
    setError("");
    const c = code.trim().toUpperCase().replace(/\s+/g, "");
    if (c.length < 3) {
      setError("El código debe tener al menos 3 caracteres.");
      return;
    }
    // percent → number; fixed → dollars to cents; shipping → no value.
    let val = 0;
    if (type === "percent") val = Math.round(Number(value) || 0);
    else if (type === "fixed") val = Math.round((Number(value) || 0) * 100);
    if (type !== "shipping" && val <= 0) {
      setError("Ingresa un valor válido.");
      return;
    }
    setBusy(true);
    try {
      const ok = await actions.save({
        code: c,
        type,
        value: val,
        active: true,
        minCents: Math.max(0, Math.round((Number(minDollars) || 0) * 100)),
        expiresAt: expires ? new Date(expires + "T23:59:59").getTime() : null,
        usageLimit: Math.max(0, Math.round(Number(usageLimit) || 0)),
      });
      if (!ok) {
        setError("No se pudo guardar el cupón.");
        return;
      }
      setCode("");
      setValue("");
      setMinDollars("");
      setExpires("");
      setUsageLimit("");
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function toggle(c: Coupon) {
    await actions.save({
      code: c.code,
      type: c.type,
      value: c.value,
      active: !c.active,
      minCents: c.minCents,
      expiresAt: c.expiresAt,
      usageLimit: c.usageLimit,
    });
    await reload();
  }

  async function del(c: Coupon) {
    if (!confirm(`¿Borrar el cupón ${c.code}?`)) return;
    await actions.remove(c.code);
    await reload();
  }

  const describe = (c: Coupon) =>
    c.type === "percent" ? `${c.value}% off` : c.type === "fixed" ? `${fmtCents(c.value)} off` : "Envío gratis";

  return (
    <>
      <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}><IconLabel name="tag" size={14}>Nuevo cupón</IconLabel></div>
        <label style={{ display: "block" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>Código</div>
          <input className="field" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="NAC10" style={{ textTransform: "uppercase" }} />
        </label>
        <label style={{ display: "block" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Tipo <HelpTip align="left" text="“% de descuento” resta un porcentaje del total; “$ de descuento” resta un monto fijo; “Envío gratis” cubre el costo de delivery." /></span></div>
          <select className="field" value={type} onChange={(e) => setType(e.target.value as CouponType)}>
            <option value="percent">% de descuento</option>
            <option value="fixed">$ de descuento</option>
            <option value="shipping">Envío gratis</option>
          </select>
        </label>
        {type !== "shipping" && (
          <label style={{ display: "block" }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
              {type === "percent" ? "Porcentaje (1-100)" : "Monto en USD"}
            </div>
            <input className="field" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={type === "percent" ? "10" : "5"} style={{ maxWidth: 140 }} />
          </label>
        )}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <label style={{ display: "block", flex: 1, minWidth: 120 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Mínimo (USD, opc.) <HelpTip align="left" text="Compra mínima para que el cupón aplique. Déjalo vacío si no quieres mínimo." /></span></div>
            <input className="field" inputMode="decimal" value={minDollars} onChange={(e) => setMinDollars(e.target.value)} placeholder="0" />
          </label>
          <label style={{ display: "block", flex: 1, minWidth: 120 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Límite de usos (opc.) <HelpTip align="left" text="Cuántas veces se puede usar en total entre todos los clientes. 0 o vacío = sin límite." /></span></div>
            <input className="field" inputMode="numeric" value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} placeholder="0 = sin límite" />
          </label>
        </div>
        <label style={{ display: "block" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>Vence (opc.)</div>
          <input type="date" className="field" value={expires} onChange={(e) => setExpires(e.target.value)} style={{ maxWidth: 180 }} />
        </label>
        {error && <div style={{ fontSize: 12.5, color: "var(--terracotta)" }}><IconLabel name="alert" size={12}>{error}</IconLabel></div>}
        <button onClick={create} className="btn btn-terracotta" disabled={busy} style={{ padding: 13, fontSize: 13.5 }}>
          {busy ? "Guardando…" : "Crear cupón"}
        </button>
      </div>

      <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", flex: "none" }}>
        Cupones
      </div>
      {loading ? (
        <div style={{ display: "grid", placeItems: "center", padding: 20 }}><div className="spinner" /></div>
      ) : coupons.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13, padding: 20 }}>Sin cupones todavía.</div>
      ) : (
        coupons.map((c) => (
          <div key={c.code} className="card" style={{ padding: "12px 16px", flex: "none", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, opacity: c.active ? 1 : 0.55 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>
                {c.code} <span style={{ fontWeight: 400, color: "var(--terracotta)", fontSize: 12.5 }}>· {describe(c)}</span>
              </div>
              <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 2 }}>
                {COUPON_TYPE_LABEL[c.type]}
                {c.minCents > 0 ? ` · mín ${fmtCents(c.minCents)}` : ""}
                {c.usageLimit > 0 ? ` · ${c.usedCount}/${c.usageLimit} usos` : ` · ${c.usedCount} usos`}
                {c.expiresAt ? ` · vence ${new Date(c.expiresAt).toISOString().slice(0, 10)}` : ""}
                {c.active ? "" : " · inactivo"}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, flex: "none" }}>
              <button onClick={() => toggle(c)} className="btn" style={{ background: c.active ? "rgb(var(--ink-rgb) / .1)" : "var(--terracotta)", color: c.active ? "rgb(var(--ink-rgb) / .7)" : "#fff", padding: "7px 12px", fontSize: 11.5, fontWeight: 700 }}>
                {c.active ? "Pausar" : "Activar"}
              </button>
              <button onClick={() => del(c)} className="btn" style={{ background: "transparent", border: "1px solid rgba(180,50,40,.4)", color: "#b03228", padding: "7px 12px", fontSize: 11.5, fontWeight: 700 }}>
                Borrar
              </button>
            </div>
          </div>
        ))
      )}
    </>
  );
}

function AnuncioTab({ onSend }: { onSend: (subject: string, message: string) => Promise<{ sent: number; total: number } | null> }) {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState("");

  const canSend = subject.trim() !== "" && message.trim() !== "" && !busy;

  async function send() {
    setError("");
    setResult(null);
    if (!subject.trim() || !message.trim()) return;
    if (!confirm("¿Enviar este anuncio a todos los suscriptores?")) return;
    setBusy(true);
    try {
      const r = await onSend(subject.trim(), message.trim());
      if (!r) {
        setError("No se pudo enviar. Revisa que el email esté configurado (Resend).");
        return;
      }
      setResult(r.total === 0 ? "No hay suscriptores todavía." : `✓ Enviado a ${r.sent} de ${r.total} suscriptores.`);
      if (r.sent > 0) {
        setSubject("");
        setMessage("");
      }
    } catch {
      setError("No se pudo enviar. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="megaphone" size={14} />Anuncio a clientes <HelpTip align="left" text="Manda un email a TODOS los suscriptores de la lista de una sola vez (por ejemplo, para avisar una horneada nueva). Te pide confirmación antes de enviar." /></span></div>
        <div style={{ fontSize: 12, color: "var(--text-faint)", marginTop: -4 }}>
          Se envía por email a todos los suscriptores de la lista.
        </div>
        <label style={{ display: "block" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>Asunto</div>
          <input className="field" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={140} placeholder="Nueva horneada este viernes 🥐" />
        </label>
        <label style={{ display: "block" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>Mensaje</div>
          <textarea className="field" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={4000} rows={6} placeholder="Cuenta la novedad… (los saltos de línea se respetan)" style={{ width: "100%", resize: "vertical" }} />
        </label>
        {error && <div style={{ fontSize: 12.5, color: "var(--terracotta)" }}><IconLabel name="alert" size={12}>{error}</IconLabel></div>}
        {result && <div style={{ fontSize: 12.5, color: "var(--ink)", fontWeight: 600 }}>{result}</div>}
        <button onClick={send} className="btn btn-terracotta" disabled={!canSend} style={{ padding: 13, fontSize: 13.5 }}>
          {busy ? "Enviando…" : "Enviar anuncio"}
        </button>
      </div>
    </>
  );
}

interface BadgeActions {
  list: () => Promise<Badge[]>;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
}
interface CustomerMetaActions {
  list: () => Promise<CustomerMeta[]>;
  save: (patch: Record<string, unknown>) => Promise<boolean>;
}

type CustomerRow = CustomerAgg & {
  badges: string[];
  manualBadges: string[];
  autoBadges: string[];
  note: string | null;
  /** Set when the account was deleted. The card stays — it's built from orders. */
  deletedAt: number | null;
};

const AVATAR_COLORS = ["#c65d3b", "#4a7c59", "#3b82f6", "#7c3aed", "#e0a458", "#0891b2", "#db2777"];
function avatarColor(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function BadgePill({ badge, active = true, onClick }: { badge: Badge; active?: boolean; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className="btn"
      style={{
        display: "inline-flex", alignItems: "center", gap: 4,
        padding: "3px 9px", borderRadius: 999, fontSize: 10.5, fontWeight: 700,
        border: `1.5px solid ${badge.color}`,
        background: active ? badge.color : "transparent",
        color: active ? "#fff" : badge.color,
        cursor: onClick ? "pointer" : "default",
        lineHeight: 1.5,
      }}
    >
      {badge.emoji ? <span>{badge.emoji}</span> : null}{badge.label}
    </button>
  );
}

function ClientesTab({ orders, badgeActions, metaActions, accountActions, seed }: { orders: Order[]; badgeActions: BadgeActions; metaActions: CustomerMetaActions; accountActions: DeleteAccountActions; seed?: { q: string; n: number } | null }) {
  const [q, setQ] = useState("");
  const [filterBadge, setFilterBadge] = useState<string | null>(null);

  // Global search picked a customer → pre-fill this tab's search with it.
  useEffect(() => {
    if (seed) {
      setQ(seed.q);
      setFilterBadge(null);
    }
  }, [seed]);
  const [custom, setCustom] = useState<Badge[]>([]);
  const [metas, setMetas] = useState<Record<string, CustomerMeta>>({});

  const allBadges = useMemo(() => mergeBadges(custom), [custom]);
  const badgeById = useMemo(() => Object.fromEntries(allBadges.map((b) => [b.id, b])), [allBadges]);

  const reloadBadges = async () => setCustom(await badgeActions.list());
  // Orders survive a deletion on purpose, so the card doesn't disappear by
  // itself — re-reading the metas is what makes the "cuenta borrada" tombstone
  // show up without a reload.
  const reloadMetas = async () => {
    const list = await metaActions.list();
    const map: Record<string, CustomerMeta> = {};
    for (const m of list) map[m.key] = m;
    setMetas(map);
  };
  useEffect(() => {
    void reloadBadges();
    void (async () => {
      const list = await metaActions.list();
      const map: Record<string, CustomerMeta> = {};
      for (const m of list) map[m.key] = m;
      setMetas(map);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Optimistic meta save (updates local state, then persists). Maps the
  // hand-edit name/phone/email to their *Override fields the UI reads.
  const saveMeta = async (key: string, patch: Partial<CustomerMeta> & { name?: string; phone?: string; email?: string }) => {
    setMetas((m) => {
      const next: CustomerMeta = { ...(m[key] ?? { key }), key };
      if (patch.note !== undefined) next.note = patch.note;
      if (patch.badges !== undefined) next.badges = patch.badges;
      if (patch.name !== undefined) next.nameOverride = patch.name.trim() || null;
      if (patch.phone !== undefined) next.phoneOverride = patch.phone.trim() || null;
      if (patch.email !== undefined) next.emailOverride = patch.email.trim() || null;
      return { ...m, [key]: next };
    });
    await metaActions.save({ key, ...patch });
  };

  const customers = useMemo(() => {
    const by: Record<string, CustomerAgg> = {};
    for (const o of orders) {
      // Un pedido cargado a mano no tiene cuenta, y todos llevan la misma
      // marca: agrupando por ella, el café que compra cada semana y la clienta
      // de Instagram salían como una sola persona. Ver lib/customerKey.ts.
      const k = customerKeyOf(o);
      if (!by[k]) by[k] = { key: k, name: o.customerName, email: o.customerEmail, phone: null, count: 0, paidCount: 0, paidCents: 0, pending: 0, lastAt: 0, orders: [] };
      const u = by[k];
      u.count++;
      if (o.paymentStatus === "paid") { u.paidCents += o.totalCents; u.paidCount++; }
      if (o.paymentStatus === "pending") u.pending++;
      if (o.createdAt >= u.lastAt) {
        u.lastAt = o.createdAt;
        if (o.customerPhone) u.phone = o.customerPhone;
      }
      if (!u.phone && o.customerPhone) u.phone = o.customerPhone;
      u.orders.push(o);
    }
    // Merge hand-edited overrides + badges, then sort (VIP first, then value).
    const rows: CustomerRow[] = Object.values(by).map((u) => {
      const m = metas[u.key];
      const manualBadges = m?.badges ?? [];
      const autoBadges = autoBadgesFor({ orderCount: u.count, paidCount: u.paidCount });
      return {
        ...u,
        name: m?.nameOverride || u.name,
        phone: m?.phoneOverride ?? u.phone,
        email: m?.emailOverride || u.email,
        manualBadges,
        autoBadges,
        badges: Array.from(new Set([...autoBadges, ...manualBadges])),
        note: m?.note ?? null,
        deletedAt: m?.deletedAt ?? null,
      };
    });
    rows.sort((a, b) => {
      const av = a.badges.includes("vip") ? 1 : 0;
      const bv = b.badges.includes("vip") ? 1 : 0;
      if (av !== bv) return bv - av;
      return b.paidCents - a.paidCents;
    });
    return rows;
  }, [orders, metas]);

  const term = q.trim().toLowerCase();
  const shown = customers.filter((c) => {
    if (filterBadge && !c.badges.includes(filterBadge)) return false;
    if (!term) return true;
    return c.name.toLowerCase().includes(term) || c.email.toLowerCase().includes(term);
  });

  // Lo que quedó en la ficha revuelta de antes. Los pedidos manuales se
  // agrupaban todos en una sola tarjeta, así que una nota o unas etiquetas
  // puestas ahí eran de "todos los clientes manuales a la vez". Ahora que cada
  // uno tiene la suya, eso queda huérfano — y desaparecer en silencio sería
  // perderle al obrador algo que escribió a mano.
  const heredada = metas[MANUAL_USER_ID];
  const hayHeredado = !!(heredada?.note?.trim() || (heredada?.badges ?? []).length > 0);

  return (
    <>
      <BadgeManager custom={custom} actions={badgeActions} onReload={reloadBadges} />

      {hayHeredado && (
        <div className="card" style={{ padding: "13px 15px", flex: "none", background: "rgb(var(--accent-rgb) / .08)", border: "1px solid rgb(var(--accent-rgb) / .3)", fontSize: 12.5, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 700, color: "var(--terracotta)", marginBottom: 5 }}>
            <IconLabel name="note" size={13}>Una nota que se quedó sin dueño</IconLabel>
          </div>
          <div style={{ color: "rgb(var(--ink-rgb) / .78)" }}>
            Antes, todos los pedidos cargados a mano compartían una sola ficha, y esto estaba escrito ahí.
            Ahora cada cliente tiene la suya: cópialo donde corresponda y descarta esto.
          </div>
          {heredada?.note?.trim() && (
            <div style={{ marginTop: 8, padding: "8px 10px", background: "var(--cream)", borderRadius: 10, fontStyle: "italic" }}>
              “{heredada.note}”
            </div>
          )}
          {(heredada?.badges ?? []).length > 0 && (
            <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 5 }}>
              {(heredada?.badges ?? []).map((id) => badgeById[id] && <BadgePill key={id} badge={badgeById[id]} />)}
            </div>
          )}
          <button
            onClick={() => void saveMeta(MANUAL_USER_ID, { note: "", badges: [] })}
            className="btn"
            style={{ marginTop: 10, padding: "7px 13px", fontSize: 12, fontWeight: 700, background: "#fff", border: "1px solid var(--terracotta)", color: "var(--terracotta)" }}
          >
            Ya lo copié, descártalo
          </button>
        </div>
      )}

      <input className="field" placeholder="Buscar cliente…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "none" }} />

      {/* Filter by badge */}
      <div className="hide-scroll" style={{ display: "flex", gap: 6, overflowX: "auto", flex: "none", paddingBottom: 2 }}>
        <button
          onClick={() => setFilterBadge(null)}
          className="btn"
          style={{ flex: "none", padding: "5px 12px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, background: filterBadge === null ? "var(--ink)" : "#fff", color: filterBadge === null ? "var(--cream)" : "var(--text-faint)", border: "1px solid var(--line)" }}
        >
          Todos
        </button>
        {allBadges.map((b) => (
          <div key={b.id} style={{ flex: "none", opacity: filterBadge && filterBadge !== b.id ? 0.5 : 1 }}>
            <BadgePill badge={b} active={filterBadge === b.id} onClick={() => setFilterBadge(filterBadge === b.id ? null : b.id)} />
          </div>
        ))}
      </div>

      {shown.length === 0 ? (
        <div style={{ textAlign: "center", color: "var(--text-faint)", fontSize: 13, padding: 20 }}>Sin clientes.</div>
      ) : (
        <div className="admin-2col">
          {shown.map((c) => (
            <CustomerCard key={c.key} c={c} allBadges={allBadges} badgeById={badgeById} onSaveMeta={saveMeta} accountActions={accountActions} onDeleted={() => void reloadMetas().catch(() => {})} />
          ))}
        </div>
      )}
    </>
  );
}

function BadgeManager({ custom, actions, onReload }: { custom: Badge[]; actions: BadgeActions; onReload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [emoji, setEmoji] = useState("");
  const [color, setColor] = useState("#c65d3b");
  const [busy, setBusy] = useState(false);

  async function add() {
    if (!label.trim()) return;
    setBusy(true);
    try {
      const ok = await actions.save({ label: label.trim(), emoji: emoji.trim() || undefined, color });
      if (ok) { setLabel(""); setEmoji(""); await onReload(); }
    } finally { setBusy(false); }
  }
  async function del(b: Badge) {
    if (!confirm(`¿Borrar el badge "${b.label}"? (no se saca de los clientes que ya lo tienen)`)) return;
    if (await actions.remove(b.id)) await onReload();
  }

  if (!open) {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flex: "none" }}>
        <button onClick={() => setOpen(true)} className="btn" style={{ background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .2)", color: "var(--ink)", padding: "11px 14px", fontSize: 13, fontWeight: 700, textAlign: "left" }}>
          <IconLabel name="tag" size={14}>Administrar badges ▾</IconLabel>
        </button>
        <HelpTip align="left" text="Los badges son etiquetas para organizar clientes (VIP, Debe, Mayorista…). Crea los tuyos con nombre, emoji y color. “Nuevo” y “Frecuente” se asignan solos." />
      </span>
    );
  }

  return (
    <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 14 }}><IconLabel name="tag" size={14}>Badges</IconLabel></div>
        <button onClick={() => setOpen(false)} style={{ background: "none", border: "none", color: "var(--text-faint)", cursor: "pointer", fontSize: 13 }}>ocultar ▲</button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        {BUILTIN_BADGES.map((b) => (
          <span key={b.id} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            <BadgePill badge={b} />
            {AUTO_BADGE_IDS.has(b.id) && <span style={{ fontSize: 9, fontWeight: 700, color: "var(--text-faint)", letterSpacing: ".06em", textTransform: "uppercase" }}>auto</span>}
          </span>
        ))}
        {custom.map((b) => (
          <span key={b.id} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            <BadgePill badge={b} />
            <button onClick={() => del(b)} style={{ background: "none", border: "none", color: "var(--text-faint)", cursor: "pointer", fontSize: 13, padding: 0 }} aria-label="Borrar badge">✕</button>
          </span>
        ))}
      </div>
      <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Crea los tuyos:</div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input className="field" value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="🙂" maxLength={2} style={{ width: 56, textAlign: "center" }} />
        <input className="field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nombre del badge" style={{ flex: 1, minWidth: 120 }} maxLength={24} />
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 40, height: 40, border: "1px solid var(--line)", borderRadius: 10, background: "#fff", padding: 2, flex: "none" }} aria-label="Color" />
        <button onClick={add} className="btn btn-terracotta" disabled={busy || !label.trim()} style={{ padding: "10px 16px", fontSize: 13 }}>
          {busy ? "…" : "Crear"}
        </button>
      </div>
    </div>
  );
}

function CustomerCard({ c, allBadges, badgeById, onSaveMeta, accountActions, onDeleted }: {
  c: CustomerRow;
  allBadges: Badge[];
  badgeById: Record<string, Badge>;
  onSaveMeta: (key: string, patch: Partial<CustomerMeta> & { name?: string; phone?: string; email?: string }) => Promise<void>;
  accountActions: DeleteAccountActions;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(c.note ?? "");
  const [noteSaved, setNoteSaved] = useState(false);
  const [form, setForm] = useState({ name: c.name, phone: c.phone ?? "", email: c.email });
  const wa = waLink(c.phone, `Hola ${c.name}, te escribo de Not a Croissant 🥐`);
  const orders = [...c.orders].sort((a, b) => b.createdAt - a.createdAt);
  const manualSet = new Set(c.manualBadges);
  const autoSet = new Set(c.autoBadges);
  const shownBadges = c.badges.map((id) => badgeById[id]).filter(Boolean) as Badge[];

  function toggleBadge(id: string) {
    if (autoSet.has(id)) return; // automatic — not hand-editable
    const next = new Set(manualSet);
    if (next.has(id)) next.delete(id); else next.add(id);
    void onSaveMeta(c.key, { badges: [...next] });
  }
  async function saveNote() {
    await onSaveMeta(c.key, { note });
    setNoteSaved(true);
    setTimeout(() => setNoteSaved(false), 1500);
  }
  async function saveEdit() {
    await onSaveMeta(c.key, { name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim() });
    setEditing(false);
  }

  return (
    <div className="card" style={{ padding: "12px 14px", flex: "none" }}>
      <button onClick={() => setOpen((v) => !v)} style={{ width: "100%", background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left", display: "flex", gap: 12, alignItems: "center" }}>
        <div style={{ width: 42, height: 42, borderRadius: "50%", background: avatarColor(c.key), color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 700, flex: "none" }}>
          {(c.name || "?").charAt(0).toUpperCase()}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</div>
            <div style={{ fontWeight: 700, color: "var(--terracotta)", flex: "none" }}>{fmtCents(c.paidCents)}</div>
          </div>
          {shownBadges.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
              {shownBadges.map((b) => <BadgePill key={b.id} badge={b} />)}
            </div>
          )}
          <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 4 }}>
            {c.count} {c.count === 1 ? "pedido" : "pedidos"}{c.pending > 0 ? ` · ${c.pending} pend.` : ""} · últ. {formatOrderDate(c.lastAt)}
          </div>
          {/* The card outlives the account on purpose (it's built from orders),
              so it has to say so — otherwise you'd try to delete it twice. */}
          {c.deletedAt && (
            <div style={{ display: "inline-block", marginTop: 5, background: "rgb(var(--ink-rgb) / .1)", color: "var(--text-faint)", fontSize: 9.5, fontWeight: 700, letterSpacing: ".04em", padding: "2px 7px", borderRadius: 999 }}>
              CUENTA BORRADA
            </div>
          )}
          {/* Sin cuenta en la aplicación: llegó por Instagram, por teléfono o
              de boca. Decirlo evita buscarle un usuario que no existe. */}
          {isManualKey(c.key) && (
            <div style={{ display: "inline-block", marginTop: 5, background: "rgb(var(--ink-rgb) / .07)", color: "var(--text-faint)", fontSize: 9.5, fontWeight: 700, letterSpacing: ".04em", padding: "2px 7px", borderRadius: 999 }}>
              SIN CUENTA · PEDIDOS A MANO
            </div>
          )}
        </div>
      </button>

      {open && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          {/* Assign badges */}
          <div>
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 6 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Badges <HelpTip align="left" text="Toca un badge para ponérselo o sacárselo. Los marcados como “auto” (Nuevo, Frecuente) se calculan solos según sus pedidos y no se editan a mano." /></span></div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              {allBadges.map((b) => {
                const isAuto = autoSet.has(b.id);
                if (isAuto) {
                  return (
                    <span key={b.id} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      <BadgePill badge={b} active />
                      <span style={{ fontSize: 9, fontWeight: 700, color: "var(--text-faint)", letterSpacing: ".06em", textTransform: "uppercase" }}>auto</span>
                    </span>
                  );
                }
                return <BadgePill key={b.id} badge={b} active={manualSet.has(b.id)} onClick={() => toggleBadge(b.id)} />;
              })}
            </div>
          </div>

          {/* Note */}
          <div>
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 6 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Nota interna <HelpTip align="left" text="Anota lo que quieras recordar de este cliente (ej. alergias, preferencias). Es privado, solo para el equipo." /></span></div>
            <textarea className="field" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Ej. siempre pide sin azúcar" style={{ width: "100%", resize: "vertical" }} />
            <button onClick={saveNote} className="btn" style={{ marginTop: 6, background: "var(--ink)", color: "var(--cream)", padding: "7px 14px", fontSize: 12, fontWeight: 700 }}>
              {noteSaved ? "✓ Guardado" : "Guardar nota"}
            </button>
          </div>

          {/* Contact + edit */}
          {!editing ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {wa && (
                <a href={wa} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, minWidth: 110, background: "#25D366", color: "#fff", padding: "8px 10px", fontSize: 12, fontWeight: 700 }}><IconLabel name="chat" size={12}>WhatsApp</IconLabel></a>
              )}
              {c.phone && (
                <a href={telHref(c.phone) ?? "#"} className="btn" style={{ flex: 1, minWidth: 90, background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", padding: "8px 10px", fontSize: 12 }}><IconLabel name="phone" size={12}>Llamar</IconLabel></a>
              )}
              <button onClick={() => { setForm({ name: c.name, phone: c.phone ?? "", email: c.email }); setEditing(true); }} className="btn" style={{ flex: "none", background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", padding: "8px 12px", fontSize: 12, fontWeight: 700 }}><IconLabel name="edit" size={12}>Editar</IconLabel></button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <input className="field" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Nombre" />
              <input className="field" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: formatPhoneInput(e.target.value) }))} placeholder="Teléfono" />
              <input className="field" type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="Email" />
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={saveEdit} className="btn btn-terracotta" style={{ flex: 1, padding: 10, fontSize: 13 }}>Guardar</button>
                <button onClick={() => setEditing(false)} className="btn" style={{ padding: 10, fontSize: 13, background: "transparent", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "rgb(var(--ink-rgb) / .7)" }}>Cancelar</button>
              </div>
            </div>
          )}

          {/* Order history */}
          <div>
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 4 }}>Historial</div>
            {orders.map((o) => (
              <div key={o.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, borderTop: "1px solid rgb(var(--ink-rgb) / .08)", padding: "6px 0" }}>
                <span>{o.orderNum} · {formatOrderDate(o.createdAt)} {o.cancelledAt ? "· ✕" : ""}</span>
                <span style={{ fontWeight: 700 }}>{fmtCents(o.totalCents)}</span>
              </div>
            ))}
          </div>

          {/* Deleting the account. Only offered on a card that IS an account:
              hand-entered orders all share one userId, so that card is every
              walk-in customer at once and must never grow this button. */}
          {isAccountId(c.key) && !c.deletedAt && (
            <div style={{ borderTop: "1px solid rgb(var(--ink-rgb) / .08)", paddingTop: 10 }}>
              <DeleteAccountBlock
                uid={c.key}
                fallbackName={c.name}
                actions={accountActions}
                onDeleted={onDeleted}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ZelleVerifyCard({ order: o, onVerify }: { order: Order; onVerify: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  // Adjuntar el comprobante desde aquí, y no sólo al cargar el pedido: la
  // captura llega casi siempre DESPUÉS —el cliente la manda por WhatsApp un
  // rato más tarde— y hasta ahora no había dónde ponerla.
  const { adjuntar, quitar } = useZelleProofAdmin();
  const [subiendo, setSubiendo] = useState(false);
  const [errorProof, setErrorProof] = useState("");

  async function conArchivo(f: File | null) {
    if (!f) return;
    setErrorProof("");
    setSubiendo(true);
    try {
      await adjuntar(o.id, f);
    } catch (e) {
      setErrorProof((e as Error).message);
    } finally {
      setSubiendo(false);
    }
  }

  async function quitarProof() {
    if (!confirm(`¿Quitar el comprobante del pedido ${o.orderNum}?`)) return;
    setErrorProof("");
    setSubiendo(true);
    try {
      await quitar(o.id);
    } catch (e) {
      setErrorProof((e as Error).message);
    } finally {
      setSubiendo(false);
    }
  }
  // No receipt = there is nothing to check the transfer against. Stop and make
  // it a deliberate decision; with a receipt on screen we don't get in the way.
  const noProof = !o.zelleProofUrl;
  async function go() {
    if (
      noProof &&
      !confirm(
        `⚠️ Este pedido NO tiene comprobante de Zelle.\n\nSolo márcalo pagado si verificaste tú misma que la transferencia llegó a la cuenta.\n\nEsta acción queda registrada a tu nombre.\n\n¿Marcar el pedido ${o.orderNum} como pagado igual?`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await onVerify();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="card" style={{ padding: "14px 16px", flex: "none", borderLeft: "4px solid var(--gold)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div style={{ fontWeight: 700, fontSize: 13.5 }}>
          {o.orderNum} · {o.customerName}
          {o.source === "manual" && (
            <span style={{ marginLeft: 6, background: "var(--cream-alt)", color: "var(--terracotta)", fontSize: 9.5, fontWeight: 700, letterSpacing: ".04em", padding: "2px 6px", borderRadius: 999, verticalAlign: "middle" }}>MANUAL</span>
          )}
        </div>
        <div style={{ fontWeight: 700, color: "var(--terracotta)" }}>{fmtCents(o.totalCents)}</div>
      </div>
      <div style={{ fontSize: 11.5, color: "var(--text-faint)", margin: "3px 0 10px" }}>
        {o.customerEmail || formatPhoneDisplay(o.customerPhone) || "Pedido manual"} · {formatOrderDate(o.createdAt)}
      </div>
      {o.zelleProofUrl ? (
        <a href={o.zelleProofUrl} target="_blank" rel="noreferrer" style={{ display: "block" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={o.zelleProofUrl} alt="Comprobante Zelle" style={{ width: "100%", maxHeight: 220, objectFit: "cover", borderRadius: 12, border: "1px solid rgb(var(--ink-rgb) / .15)" }} />
          <div style={{ fontSize: 11, color: "var(--terracotta)", marginTop: 4, fontWeight: 700 }}>Ver comprobante en grande →</div>
        </a>
      ) : (
        <div style={{ fontSize: 12, color: "var(--terracotta)", lineHeight: 1.45, background: "rgb(var(--accent-rgb) / .08)", border: "1px solid rgb(var(--accent-rgb) / .28)", borderRadius: 10, padding: "9px 11px" }}>
          <b><IconLabel name="alert" size={13}>Sin comprobante.</IconLabel></b> El cliente todavía no subió la captura de la transferencia. Antes de marcarlo pagado, mira tú misma en tu cuenta de Zelle que el dinero haya llegado.
        </div>
      )}

      {/* Subir o cambiar la captura desde el panel. Si te la mandaron por
          WhatsApp, aquí es donde deja de vivir en un chat. */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            minHeight: 40,
            padding: "0 13px",
            borderRadius: 999,
            border: "1px solid rgb(var(--ink-rgb) / .25)",
            fontSize: 12.5,
            fontWeight: 700,
            color: "rgb(var(--ink-rgb) / .75)",
            cursor: subiendo ? "wait" : "pointer",
            opacity: subiendo ? 0.5 : 1,
          }}
        >
          <input type="file" accept="image/*" style={{ display: "none" }} disabled={subiendo} onChange={(e) => conArchivo(e.target.files?.[0] ?? null)} />
          <IconLabel name="paperclip" size={14}>
            {subiendo ? "Subiendo…" : o.zelleProofUrl ? "Cambiar comprobante" : "Adjuntar comprobante"}
          </IconLabel>
        </label>
        {o.zelleProofUrl && !subiendo && (
          <button
            type="button"
            onClick={quitarProof}
            style={{ background: "none", border: 0, padding: "10px 0", fontSize: 12, color: "var(--text-faint)", cursor: "pointer" }}
          >
            Quitar
          </button>
        )}
      </div>
      {errorProof && (
        <div style={{ fontSize: 12, color: "var(--terracotta)", fontWeight: 600, marginTop: 6 }}>
          <IconLabel name="alert" size={12}>{errorProof}</IconLabel>
        </div>
      )}
      <button
        onClick={go}
        className={noProof ? "btn" : "btn btn-primary"}
        disabled={busy}
        style={{
          width: "100%",
          padding: 11,
          fontSize: 12.5,
          marginTop: 10,
          ...(noProof ? { background: "transparent", border: "1.5px solid var(--terracotta)", color: "var(--terracotta)", fontWeight: 700 } : null),
        }}
      >
        {busy ? "..." : noProof ? "✓ Marcar como pagado sin comprobante" : "✓ Marcar como pagado"}
      </button>
      <HelpTip align="right" text="Confirma esto solo después de ver que la transferencia de Zelle llegó realmente a tu cuenta. Marca el pedido como pagado y le avisa al cliente. Queda registrado a tu nombre en el Registro de actividad." />
    </div>
  );
}

// ── Catálogo (edit price / availability) ─────────────────────────────
interface ProductActions {
  save: (patch: Record<string, unknown>) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  saveConfig: (patch: Record<string, unknown>) => Promise<boolean>;
}

interface BizConfig {
  zelleRecipient: string;
  zelleName: string;
  pickupPoints: string[];
  maxDozensPerDay: number;
  deliveryFeeCents: number;
  cardFeePct: number;
  /** Días que tiene un cliente para pagar una factura de Stripe. */
  invoiceDaysUntilDue: number;
  closedMessage: string;
}

function BusinessConfig({ config, onSave }: { config: BizConfig; onSave: (patch: Record<string, unknown>) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [recipient, setRecipient] = useState(config.zelleRecipient);
  const [name, setName] = useState(config.zelleName);
  const [pickups, setPickups] = useState(config.pickupPoints.join("\n"));
  const [maxDozens, setMaxDozens] = useState(config.maxDozensPerDay ? String(config.maxDozensPerDay) : "");
  const [deliveryFee, setDeliveryFee] = useState(String((config.deliveryFeeCents ?? DEFAULT_DELIVERY_FEE_CENTS) / 100));
  const [cardFee, setCardFee] = useState(config.cardFeePct ? String(config.cardFeePct) : "");
  const [invoiceDays, setInvoiceDays] = useState(String(config.invoiceDaysUntilDue ?? DEFAULT_INVOICE_DAYS));
  const [closedMessage, setClosedMessage] = useState(config.closedMessage);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const joined = config.pickupPoints.join("|");
  useEffect(() => {
    setRecipient(config.zelleRecipient);
    setName(config.zelleName);
    setPickups(config.pickupPoints.join("\n"));
    setMaxDozens(config.maxDozensPerDay ? String(config.maxDozensPerDay) : "");
    setDeliveryFee(String((config.deliveryFeeCents ?? DEFAULT_DELIVERY_FEE_CENTS) / 100));
    setCardFee(config.cardFeePct ? String(config.cardFeePct) : "");
    setInvoiceDays(String(config.invoiceDaysUntilDue ?? DEFAULT_INVOICE_DAYS));
    setClosedMessage(config.closedMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.zelleRecipient, config.zelleName, joined, config.maxDozensPerDay, config.deliveryFeeCents, config.invoiceDaysUntilDue, config.closedMessage]);

  async function save() {
    setBusy(true);
    setSaved(false);
    try {
      const ok = await onSave({
        zelleRecipient: recipient.trim(),
        zelleName: name.trim(),
        pickupPoints: pickups.split(/[\n,]/).map((s) => s.trim()).filter(Boolean),
        maxDozensPerDay: Math.max(0, Math.floor(Number(maxDozens)) || 0),
        deliveryFeeCents: Math.max(0, Math.round((Number(deliveryFee) || 0) * 100)),
        cardFeePct: Math.max(0, Math.min(10, Number(cardFee) || 0)),
        invoiceDaysUntilDue: invoiceDaysFrom(invoiceDays),
        closedMessage: closedMessage.trim(),
      });
      if (ok) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="btn" style={{ flex: "none", background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .2)", color: "var(--ink)", padding: "12px 14px", fontSize: 13, fontWeight: 700, textAlign: "left" }}>
        <IconLabel name="settings" size={14}>Ajustes del negocio (Zelle · entrega · producción) ▾</IconLabel>
      </button>
    );
  }

  return (
    <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}><IconLabel name="settings" size={15}>Ajustes del negocio</IconLabel></div>
        <button onClick={() => setOpen(false)} style={{ background: "none", border: "none", color: "var(--text-faint)", cursor: "pointer", fontSize: 13 }}>ocultar ▲</button>
      </div>

      {/* Cobros */}
      <CfgGroup label={<IconLabel name="card" size={14}>Cobros</IconLabel>} hint="Datos que ve el cliente al pagar por Zelle.">
        <CfgField label="Zelle · correo o teléfono">
          <input className="field" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="pagos@notacroissant.com" />
        </CfgField>
        <CfgField label="Zelle · titular">
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Not a Croissant" />
        </CfgField>
        <CfgField
          label={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              Recargo por tarjeta (%, 0 = sin recargo)
              <HelpTip align="left" text="Se suma este % al total SOLO cuando pagan con tarjeta/Apple/Google (Zelle nunca lo paga) y se muestra como línea aparte antes de pagar. Ojo: las reglas de Visa/Mastercard no permiten recargos en tarjetas de DÉBITO y NY exige mostrarlo claro — muchos negocios prefieren dejarlo en 0 e incentivar Zelle." />
            </span>
          }
        >
          <input className="field" inputMode="decimal" value={cardFee} onChange={(e) => setCardFee(e.target.value)} placeholder="0" style={{ maxWidth: 110 }} />
        </CfgField>

        <CfgField
          label={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              Plazo de las facturas (días)
              <HelpTip align="left" text="Cuántos días tiene un cliente para pagar una factura que le mandas por Stripe desde un pedido. 0 = vence el mismo día. Los métodos de pago que verá (tarjeta, transferencia) NO se ponen aquí: son los que tengas configurados en tu cuenta de Stripe." />
            </span>
          }
        >
          <input className="field" inputMode="numeric" value={invoiceDays} onChange={(e) => setInvoiceDays(e.target.value)} placeholder={String(DEFAULT_INVOICE_DAYS)} style={{ maxWidth: 110 }} />
        </CfgField>
      </CfgGroup>

      {/* Entrega */}
      <CfgGroup label={<span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="truck" size={14} />Entrega <HelpTip align="left" text="Los puntos de retiro que ve el cliente (uno por línea) y el costo de envío que se suma a los pedidos de delivery. Costo 0 = envío gratis." /></span>} hint="Puntos de retiro y costo de envío.">
        <CfgField label="Puntos de retiro (uno por línea)">
          <textarea className="field" value={pickups} onChange={(e) => setPickups(e.target.value)} rows={2} placeholder="Williamsburg&#10;Astoria" style={{ width: "100%", resize: "vertical" }} />
        </CfgField>
        <CfgField label="Costo de delivery (USD, 0 = gratis)">
          <div style={{ display: "flex", alignItems: "center", gap: 6, maxWidth: 140 }}>
            <span style={{ fontWeight: 700, color: "var(--text-faint)" }}>$</span>
            <input className="field" inputMode="decimal" value={deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} placeholder="10" />
          </div>
        </CfgField>
      </CfgGroup>

      {/* Producción */}
      <CfgGroup label={<span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="flame" size={14} />Producción <HelpTip align="left" text="Tope de docenas que aceptas por día. Cuando se llega al tope, la tienda deja de tomar pedidos para ese día. 0 = sin límite." /></span>} hint="Tope de docenas que puedes hornear por día.">
        <CfgField label="Máx. docenas por día (0 = sin límite)">
          <input className="field" inputMode="numeric" value={maxDozens} onChange={(e) => setMaxDozens(e.target.value)} placeholder="0" style={{ maxWidth: 120 }} />
        </CfgField>
      </CfgGroup>

      {/* Tienda cerrada */}
      <CfgGroup label={<span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="moon" size={14} />Tienda cerrada <HelpTip align="left" text="Este mensaje se le muestra al cliente cuando cierras la tienda (por vacaciones, etc.). Para cerrarla, usa el interruptor de arriba." /></span>} hint="Se muestra a los clientes cuando cierras la tienda (arriba).">
        <CfgField label="Mensaje">
          <textarea className="field" value={closedMessage} onChange={(e) => setClosedMessage(e.target.value)} rows={2} placeholder="Estamos cerrados por vacaciones. Volvemos el 15." style={{ width: "100%", resize: "vertical" }} />
        </CfgField>
      </CfgGroup>

      <button onClick={save} className="btn btn-terracotta" disabled={busy} style={{ padding: 13, fontSize: 14 }}>
        {busy ? "Guardando…" : saved ? "✓ Guardado" : "Guardar ajustes"}
      </button>
    </div>
  );
}

function CfgGroup({ label, hint, children }: { label: React.ReactNode; hint?: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 9, paddingTop: 12, borderTop: "1px solid rgb(var(--ink-rgb) / .08)" }}>
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--ink)" }}>{label}</div>
        {hint && <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 2 }}>{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function CfgField({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <label style={{ display: "block" }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>{label}</div>
      {children}
    </label>
  );
}

function CatalogoTab({ actions, canPrice, orders = [] }: { actions: ProductActions; canPrice: boolean; orders?: Order[] }) {
  const [docs, setDocs] = useState<Record<string, Record<string, unknown>>>({});
  const [preordersOpen, setPreordersOpen] = useState(true);
  const [blockedDates, setBlockedDates] = useState<string[]>([]);
  const [cfg, setCfg] = useState<BizConfig>({ zelleRecipient: "", zelleName: "", pickupPoints: [], maxDozensPerDay: 0, deliveryFeeCents: DEFAULT_DELIVERY_FEE_CENTS, cardFeePct: 0, invoiceDaysUntilDue: DEFAULT_INVOICE_DAYS, closedMessage: "" });

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, "products"),
      (snap) => {
        const next: Record<string, Record<string, unknown>> = {};
        snap.forEach((d) => (next[d.id] = d.data()));
        setDocs(next);
      },
      () => setDocs({})
    );
    return unsub;
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, "config", "store"),
      (snap) => {
        const d = (snap.exists() ? snap.data() : {}) as Record<string, unknown>;
        setPreordersOpen(d.preordersOpen !== false);
        setBlockedDates(normalizarBloqueadas(d.blockedDates));
        setCfg({
          zelleRecipient: typeof d.zelleRecipient === "string" ? d.zelleRecipient : "",
          zelleName: typeof d.zelleName === "string" ? d.zelleName : "",
          pickupPoints: Array.isArray(d.pickupPoints) ? (d.pickupPoints as unknown[]).filter((x): x is string => typeof x === "string") : [],
          maxDozensPerDay: Number(d.maxDozensPerDay) || 0,
          deliveryFeeCents: typeof d.deliveryFeeCents === "number" ? d.deliveryFeeCents : DEFAULT_DELIVERY_FEE_CENTS,
          cardFeePct: typeof d.cardFeePct === "number" && d.cardFeePct > 0 ? d.cardFeePct : 0,
          invoiceDaysUntilDue: invoiceDaysFrom(d.invoiceDaysUntilDue),
          closedMessage: typeof d.closedMessage === "string" ? d.closedMessage : "",
        });
      },
      () => setPreordersOpen(true)
    );
    return unsub;
  }, []);

  const products = buildCatalog(docs);

  return (
    <>
      {/* Opening/closing the store and the business settings move money and
          capacity around, so they stay with the owner; an editor sees the
          catalog and the site photos. */}
      {canPrice && (
      <div className="card" style={{ padding: "14px 16px", flex: "none", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Tienda</div>
          <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>
            {preordersOpen ? "Abierta · reciben pedidos" : "Cerrada · no reciben pedidos"}
          </div>
        </div>
        <button
          onClick={() => actions.saveConfig({ preordersOpen: !preordersOpen })}
          className="btn"
          style={{ background: preordersOpen ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .12)", color: preordersOpen ? "#fff" : "var(--text-faint)", padding: "8px 16px", fontSize: 12.5, fontWeight: 700 }}
        >
          {preordersOpen ? "Abierta" : "Cerrada"}
        </button>
      </div>
      )}

      {canPrice && (
        <div className="card" style={{ padding: "14px 16px", flex: "none" }}>
          <AgendaSemana
            orders={orders}
            blockedDates={blockedDates}
            maxDozensPerDay={cfg.maxDozensPerDay}
            onBlockedChange={async (fechas) =>
              (await actions.saveConfig({ blockedDates: fechas })) ? null : "No se pudo guardar. Prueba de nuevo."
            }
          />
        </div>
      )}

      {canPrice && <BusinessConfig config={cfg} onSave={actions.saveConfig} />}
      <SiteMediaConfig onSave={actions.saveConfig} />

      <div style={{ flex: "none" }}>
        <SectionLabel>Productos</SectionLabel>
        <div style={{ fontSize: 12, color: "var(--text-faint)", marginTop: 4 }}>
          Cambia precio, imagen o disponibilidad. Se aplica al instante en la tienda y en el cobro.
        </div>
      </div>
      {/* Las fichas de producto también en dos columnas en un monitor: son
          largas —nombre, precios, mayorista, stock, mínimo— y una debajo de
          otra a 1200px de ancho es medio metro de scroll por cambiar un precio. */}
      <div className="admin-2col">
        {products.map((p) => (
          <ProductRow key={p.id} product={p} actions={actions} isCore={!!CATALOG_BY_ID[p.id]} canPrice={canPrice} />
        ))}
      </div>

      {canPrice && <AddProductForm onSave={actions.save} />}
    </>
  );
}

/**
 * One price, with a label that names its unit.
 *
 * The whole point: the same box used to say only "$" and mean the price of a
 * DOZEN on clásicas and the price of ONE medialuna on rellenas.
 */
function PriceField({ label, help, value, onChange, valid, placeholder, optional }: {
  label: string;
  help: string;
  value: string;
  onChange: (v: string) => void;
  valid: boolean;
  placeholder?: string;
  optional?: boolean;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{ flex: 1, fontSize: 12.5, color: "rgb(var(--ink-rgb) / .7)", display: "inline-flex", alignItems: "center", gap: 5 }}>
        {label}
        <HelpTip align="left" text={help} />
      </span>
      <span style={{ fontSize: 14, fontWeight: 700, color: valid ? "var(--ink)" : "var(--terracotta)" }}>$</span>
      <input
        className="field"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        style={{
          maxWidth: 92,
          padding: "8px 10px",
          fontSize: 13.5,
          textAlign: "right",
          borderColor: valid ? undefined : "var(--terracotta)",
        }}
      />
      {optional && <span style={{ fontSize: 10.5, color: "var(--text-faint)", width: 46 }}>opcional</span>}
      {!optional && <span style={{ width: 46 }} />}
    </div>
  );
}

function ProductRow({ product, actions, isCore, canPrice }: { product: Product; actions: ProductActions; isCore: boolean; canPrice: boolean }) {
  const [dollars, setDollars] = useState((product.priceCents / 100).toString());
  const [active, setActive] = useState(product.active);
  // Stock as text: "" = unlimited, "0" = sold out.
  const [stockStr, setStockStr] = useState(typeof product.stock === "number" ? String(product.stock) : "");
  // Per-dozen price for unit products ("" = no dozen deal).
  const [dzStr, setDzStr] = useState(typeof product.dozenPriceCents === "number" ? (product.dozenPriceCents / 100).toString() : "");
  // Per-HALF-dozen price for dozen products ("" = only whole dozens in the shop).
  const [hdStr, setHdStr] = useState(typeof product.halfDozenPriceCents === "number" ? (product.halfDozenPriceCents / 100).toString() : "");
  // La segunda lista de precios: lo que paga un mayorista ("" = no tiene, y al
  // por mayor se le cobra el de siempre).
  const [wsStr, setWsStr] = useState(typeof product.wholesalePriceCents === "number" ? (product.wholesalePriceCents / 100).toString() : "");
  const [wsDzStr, setWsDzStr] = useState(typeof product.wholesaleDozenPriceCents === "number" ? (product.wholesaleDozenPriceCents / 100).toString() : "");
  // Smallest amount a customer may order ("" or 1 = no minimum).
  const [minStr, setMinStr] = useState(
    typeof product.minQty === "number" && product.minQty > 0 ? fmtQty(product.minQty) : ""
  );
  // What the product is CALLED. The API always accepted these; the form just
  // never showed them, so the catalog was effectively read-only except photos.
  const [nameEs, setNameEs] = useState(product.nameEs);
  const [nameEn, setNameEn] = useState(product.nameEn);
  // Kept only so the "this is covering your price" warning disappears the
  // moment you clear it. There is no input for it any more: it replaces the
  // whole price line in the shop while the cart keeps charging the numbers,
  // which is a way to advertise one price and charge another.
  const [sub, setSub] = useState(product.sub ?? "");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const [imgErr, setImgErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDollars((product.priceCents / 100).toString());
    setActive(product.active);
    setStockStr(typeof product.stock === "number" ? String(product.stock) : "");
    setDzStr(typeof product.dozenPriceCents === "number" ? (product.dozenPriceCents / 100).toString() : "");
    setHdStr(typeof product.halfDozenPriceCents === "number" ? (product.halfDozenPriceCents / 100).toString() : "");
    setWsStr(typeof product.wholesalePriceCents === "number" ? (product.wholesalePriceCents / 100).toString() : "");
    setWsDzStr(typeof product.wholesaleDozenPriceCents === "number" ? (product.wholesaleDozenPriceCents / 100).toString() : "");
    setNameEs(product.nameEs);
    setNameEn(product.nameEn);
    setSub(product.sub ?? "");
  }, [product.priceCents, product.active, product.stock, product.dozenPriceCents, product.halfDozenPriceCents, product.wholesalePriceCents, product.wholesaleDozenPriceCents, product.nameEs, product.nameEn, product.sub]);

  const stockVal: number | null = stockStr.trim() === "" ? null : Math.max(0, Math.round(Number(stockStr)));
  const stockDirty = stockVal !== (typeof product.stock === "number" ? product.stock : null);
  const validStock = stockStr.trim() === "" || (Number.isFinite(Number(stockStr)) && Number(stockStr) >= 0);
  const dzVal: number | null = dzStr.trim() === "" ? null : Math.round(parseFloat(dzStr) * 100);
  const dzDirty = dzVal !== (typeof product.dozenPriceCents === "number" ? product.dozenPriceCents : null);
  const validDz = dzStr.trim() === "" || (Number.isFinite(parseFloat(dzStr)) && parseFloat(dzStr) > 0);
  // "½" is the whole point for a dozen product, so accept it as typed as well
  // as "0.5" or ",5" — the owner shouldn't have to know which one we parse.
  const minEmpty = minStr.trim() === "";
  const minNum = parseQty(minStr);
  const minVal: number | null = minEmpty ? null : Math.max(0, minNum);
  const validMin = minEmpty || (Number.isFinite(minNum) && minNum >= 0);
  const minDirty = minVal !== (typeof product.minQty === "number" && product.minQty > 0 ? product.minQty : null);
  const hdVal: number | null = hdStr.trim() === "" ? null : Math.round(parseFloat(hdStr) * 100);
  const hdDirty = hdVal !== (typeof product.halfDozenPriceCents === "number" ? product.halfDozenPriceCents : null);
  const validHd = hdStr.trim() === "" || (Number.isFinite(parseFloat(hdStr)) && parseFloat(hdStr) > 0);
  const wsVal: number | null = wsStr.trim() === "" ? null : Math.round(parseFloat(wsStr) * 100);
  const wsDirty = wsVal !== (typeof product.wholesalePriceCents === "number" ? product.wholesalePriceCents : null);
  const validWs = wsStr.trim() === "" || (Number.isFinite(parseFloat(wsStr)) && parseFloat(wsStr) > 0);
  const wsDzVal: number | null = wsDzStr.trim() === "" ? null : Math.round(parseFloat(wsDzStr) * 100);
  const wsDzDirty = wsDzVal !== (typeof product.wholesaleDozenPriceCents === "number" ? product.wholesaleDozenPriceCents : null);
  const validWsDz = wsDzStr.trim() === "" || (Number.isFinite(parseFloat(wsDzStr)) && parseFloat(wsDzStr) > 0);
  const textDirty = nameEs.trim() !== product.nameEs || nameEn.trim() !== product.nameEn;
  const dirty = Math.round(parseFloat(dollars) * 100) !== product.priceCents || active !== product.active || stockDirty || dzDirty || hdDirty || minDirty || textDirty || wsDirty || wsDzDirty;
  const validPrice = Number.isFinite(parseFloat(dollars)) && parseFloat(dollars) > 0;

  const validName = nameEs.trim() !== "";

  // What the shop would print if you saved right now — built with the very
  // same priceLabel() the shop calls, so the two can't drift apart.
  const typed: Product = {
    ...product,
    sub: "",
    priceCents: validPrice ? Math.round(parseFloat(dollars) * 100) : product.priceCents,
    halfDozenPriceCents: validHd ? hdVal : (product.halfDozenPriceCents ?? null),
    dozenPriceCents: validDz ? dzVal : (product.dozenPriceCents ?? null),
  };
  const preview = priceLabel(typed);
  const warnings = priceWarnings(typed);
  // La misma vista previa, pero de la lista mayorista — construida con la
  // MISMA wholesaleView() que usa el pedido, para que lo que se lee aquí sea
  // lo que se va a cobrar.
  const typedWs: Product = { ...typed, wholesalePriceCents: validWs ? wsVal : null, wholesaleDozenPriceCents: validWsDz ? wsDzVal : null };
  const wsPreview = hasWholesalePrice(typedWs) ? priceLabel(wholesaleView(typedWs)) : "";

  async function save() {
    if (!validPrice || !validStock || !validDz || !validHd || !validMin || !validName || !validWs || !validWsDz) return;
    setBusy(true);
    setSaved(false);
    try {
      if (
        await actions.save({
          id: product.id,
          priceCents: Math.round(parseFloat(dollars) * 100),
          active,
          stock: stockVal,
          dozenPriceCents: dzVal,
          halfDozenPriceCents: hdVal,
          wholesalePriceCents: wsVal,
          wholesaleDozenPriceCents: wsDzVal,
          minQty: minVal,
          nameEs: nameEs.trim(),
          // Falls back to the Spanish name so an English customer never sees a
          // blank where a product should be.
          nameEn: nameEn.trim() || nameEs.trim(),
        })
      ) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } finally {
      setBusy(false);
    }
  }

  /** Drop the free-text line that's covering this product's real price. */
  async function clearSub() {
    setBusy(true);
    try {
      if (await actions.save({ id: product.id, sub: "" })) {
        setSub("");
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } finally {
      setBusy(false);
    }
  }

  async function onImage(f: File | null) {
    if (!f) return;
    setImgBusy(true);
    setImgErr("");
    try {
      const ext = (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const url = await uploadImage(`product-images/${product.id}/photo.${ext}`, f);
      await actions.save({ id: product.id, imageUrl: url });
    } catch (e) {
      setImgErr((e as Error).message);
    } finally {
      setImgBusy(false);
    }
  }

  async function remove() {
    if (!confirm(`¿Borrar "${product.nameEs}"?`)) return;
    await actions.remove(product.id);
  }

  return (
    <div className="card" style={{ padding: "14px 16px", flex: "none", opacity: active ? 1 : 0.6 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button
          onClick={() => fileRef.current?.click()}
          title="Cambiar imagen"
          style={{ width: 44, height: 44, borderRadius: 10, border: "1px solid rgb(var(--ink-rgb) / .15)", background: "var(--cream-alt)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, overflow: "hidden", flex: "none", cursor: "pointer" }}
        >
          {imgBusy ? "…" : product.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.imageUrl} alt={product.nameEs} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          ) : (
            product.emoji
          )}
        </button>
        <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => onImage(e.target.files?.[0] ?? null)} />
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{nameEs.trim() || product.nameEs}</div>
          <div style={{ fontSize: 11.5, color: "var(--text-faint)" }}>Toca la foto para cambiarla</div>
        </div>
        <button
          onClick={() => setActive((a) => !a)}
          className="btn"
          style={{ background: active ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .12)", color: active ? "#fff" : "var(--text-faint)", padding: "6px 12px", fontSize: 12, fontWeight: 700 }}
        >
          {active ? "Activo" : "Oculto"}
        </button>
        <HelpTip align="right" text="“Oculto” saca el producto de la tienda sin borrarlo. Útil cuando se agota algo por un tiempo." />
      </div>
      {imgErr && <div style={{ fontSize: 11, color: "var(--terracotta)", marginTop: 6 }}>{imgErr}</div>}

      {/* What it's called. Editors change how the shop reads; only the owner
          changes what it costs — the price fields below are gated separately. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 12 }}>
        <span style={{ fontSize: 11.5, color: "var(--text-faint)", display: "inline-flex", alignItems: "center", gap: 5 }}>
          Nombre
          <HelpTip text="Como se llama el producto en la tienda, en el checkout, en la lista de horneada y en los mails. Cambialo cuando quieras: los pedidos viejos conservan el nombre que tenían cuando se hicieron." />
        </span>
        <input
          className="field"
          value={nameEs}
          onChange={(e) => setNameEs(e.target.value)}
          placeholder="Clásicas fresh"
          aria-label="Nombre del producto"
          style={{ padding: "9px 12px", fontSize: 13 }}
        />
        {!validName && (
          <span style={{ fontSize: 11, color: "var(--terracotta)" }}>El nombre no puede quedar vacío.</span>
        )}

        <span style={{ fontSize: 11.5, color: "var(--text-faint)", display: "inline-flex", alignItems: "center", gap: 5 }}>
          Nombre en inglés
          <HelpTip text="Lo que ve quien tiene la app en inglés. Si lo dejas vacío se usa el nombre en español, así nunca queda un producto sin nombre." />
        </span>
        <input
          className="field"
          value={nameEn}
          onChange={(e) => setNameEn(e.target.value)}
          placeholder={nameEs.trim() || "Fresh classic"}
          aria-label="Nombre en inglés"
          style={{ padding: "9px 12px", fontSize: 13 }}
        />

      </div>

      {/* A price the owner can't see is a price they can't fix. `sub` overrides
          the whole price line, so when one is set it gets said out loud with a
          one-tap way out — the input that used to write it is gone. */}
      {sub ? (
        <div
          style={{
            marginTop: 12,
            color: "var(--terracotta)",
            background: "rgb(var(--accent-rgb) / .08)",
            border: "1px solid rgb(var(--accent-rgb) / .28)",
            borderRadius: 10,
            padding: "10px 12px",
            fontSize: 12.5,
            lineHeight: 1.5,
          }}
        >
          <b><IconLabel name="alert" size={13}>Este producto tiene un texto propio que tapa el precio.</IconLabel></b>
          <div style={{ marginTop: 3 }}>
            En la tienda el cliente ve «{sub}» en vez de tus precios.
          </div>
          {canPrice ? (
            <button
              onClick={clearSub}
              className="btn"
              disabled={busy}
              style={{ marginTop: 8, padding: "7px 12px", fontSize: 12, background: "#fff", border: "1px solid var(--terracotta)", color: "var(--terracotta)", fontWeight: 700 }}
            >
              {busy ? "..." : "Quitarlo y mostrar el precio"}
            </button>
          ) : (
            <div style={{ marginTop: 5, fontStyle: "italic" }}>Pídele a una admin que lo saque.</div>
          )}
        </div>
      ) : null}

      {/* ── Precios ──────────────────────────────────────────────────────
          One labelled row per field, each naming its unit. The old layout had
          a bare "$" that meant the price of a DOZEN on clásicas and the price
          of ONE medialuna on rellenas, with nothing on screen saying which —
          and typing into the wrong one silently mispriced the product. */}
      {canPrice && (
        <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)" }}>
            Precios
          </div>

          <PriceField
            label={product.unit === "dozen" ? "Precio de la docena" : "Precio de una unidad"}
            help={
              product.unit === "dozen"
                ? "Este producto se vende POR DOCENA, así que aquí va lo que sale la docena entera (12 medialunas), no lo que sale una."
                : "Este producto se vende POR UNIDAD, así que aquí va lo que sale UNA medialuna, no la docena. El precio de la docena, si le haces precio especial, va en el campo de abajo."
            }
            value={dollars}
            onChange={setDollars}
            valid={validPrice}
          />

          {product.unit === "dozen" && (
            <PriceField
              label="Precio de la ½ docena"
              help="Lo que sale media docena (6 medialunas). Ponerlo es lo que habilita la opción “½ doc” en la tienda; déjalo vacío y solo se venden docenas enteras. No se calcula solo: el precio lo eliges tú."
              value={hdStr}
              onChange={setHdStr}
              valid={validHd}
              placeholder="—"
              optional
            />
          )}

          {product.unit === "unit" && (
            <PriceField
              label="Precio de la docena (12 unidades)"
              help="Precio especial por llevar 12. Ej.: la unidad $4.75 pero la docena $50 — el cliente paga $50 por cada 12 y el precio de unidad por las sueltas. Vacío = sin precio especial, se cobran 12 × el precio de unidad."
              value={dzStr}
              onChange={setDzStr}
              valid={validDz}
              placeholder="—"
              optional
            />
          )}

          {/* The one thing that makes the fields above unambiguous: the exact
              line the shop will print, built with the same priceLabel() the
              shop uses, updating as you type. */}
          <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "9px 12px" }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)" }}>
              Así lo ve el cliente
            </div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--terracotta)", marginTop: 3 }}>
              {preview || "—"}
            </div>
          </div>

          {/* Warn, never block: the owner may have a reason. */}
          {warnings.map((w) => (
            <div key={w} style={{ fontSize: 12, color: "var(--terracotta)", lineHeight: 1.45 }}>
              <IconLabel name="alert" size={12}>{w}</IconLabel>
            </div>
          ))}

          {/* ── Precio mayorista ───────────────────────────────────────
              La segunda lista. Va aquí y no en una pantalla aparte porque es
              el mismo precio contado para otro cliente, y es donde uno lo
              busca cuando piensa "¿cuánto le cobro al café?". */}
          <div style={{ marginTop: 6, paddingTop: 12, borderTop: "1px dashed rgb(var(--ink-rgb) / .18)", display: "flex", flexDirection: "column", gap: 9 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-faint)" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                Precio mayorista
                <HelpTip align="left" text="Lo que paga un cliente al por mayor (un café, un negocio). No sale en la tienda: sólo se usa cuando marcas un pedido manual como “Mayorista”. Si lo dejas vacío, a los mayoristas se les cobra el precio de siempre por este producto." />
              </span>
            </div>

            <PriceField
              label={product.unit === "dozen" ? "Mayorista · la docena" : "Mayorista · una unidad"}
              help={
                product.unit === "dozen"
                  ? "Lo que le sale la docena entera a un mayorista. Vacío = le cobras el precio normal."
                  : "Lo que le sale UNA medialuna a un mayorista. Vacío = le cobras el precio normal."
              }
              value={wsStr}
              onChange={setWsStr}
              valid={validWs}
              placeholder="—"
              optional
            />

            {product.unit === "unit" && (
              <PriceField
                label="Mayorista · la docena (12 unidades)"
                help="Precio mayorista por llevar 12. Vacío = se cobran 12 × el precio mayorista de unidad."
                value={wsDzStr}
                onChange={setWsDzStr}
                valid={validWsDz}
                placeholder="—"
                optional
              />
            )}

            {wsPreview ? (
              <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "9px 12px" }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)" }}>
                  Así lo paga un mayorista
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--terracotta)", marginTop: 3 }}>{wsPreview}</div>
                {product.unit === "dozen" && validHd && (hdVal ?? product.halfDozenPriceCents ?? 0) > 0 && (
                  <div style={{ fontSize: 11.5, color: "var(--text-faint)", marginTop: 3 }}>
                    La ½ docena mayorista sale a la mitad de la docena mayorista.
                  </div>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: "var(--text-faint)", lineHeight: 1.45 }}>
                Sin precio mayorista: a un pedido mayorista se le cobra {fmtCents(typed.priceCents)} igual que a todos.
              </div>
            )}
          </div>
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11.5, color: "var(--text-faint)", display: "inline-flex", alignItems: "center", gap: 5 }}>
          Stock
          <HelpTip text="Cuántas unidades quedan a la venta. Al llegar a 0 la tienda muestra “Agotado”. Vacío = sin límite. Se descuenta solo con cada pedido." />
        </span>
        <input
          className="field"
          inputMode="numeric"
          placeholder="∞"
          value={stockStr}
          onChange={(e) => setStockStr(e.target.value)}
          style={{ maxWidth: 64 }}
        />
        <span style={{ fontSize: 11.5, color: "var(--text-faint)", display: "inline-flex", alignItems: "center", gap: 5 }}>
          {product.unit === "dozen" ? "Mínimo (doc)" : "Mínimo (u)"}
          <HelpTip
            text={
              product.unit === "dozen"
                ? "La cantidad más chica que un cliente puede pedir, en docenas. Escribe “½” y la media docena se puede vender sola, sin tener que completar la docena con otro producto. Escribe “1” y solo se venden docenas enteras (desaparece la opción ½ de la tienda). Vacío = como hasta ahora: se puede elegir ½, pero el pedido tiene que sumar una docena entre productos. Desde “Pedido manual” tú cargas lo que quieras igual."
                : "La cantidad más chica que un cliente puede pedir, en unidades. Sirve para lo que no rinde hacer de a uno — la crema pastelera va de a 3 porque la crema la hacen ustedes. La tienda no lo deja pedir por debajo y se lo explica. Vacío = sin mínimo. Desde “Pedido manual” tú cargas lo que quieras igual."
            }
          />
        </span>
        <input
          className="field"
          inputMode="decimal"
          placeholder={product.unit === "dozen" ? "½" : "—"}
          value={minStr}
          onChange={(e) => setMinStr(e.target.value)}
          style={{ maxWidth: 64 }}
        />
        <button onClick={save} className="btn btn-primary" disabled={busy || !dirty || !validPrice || !validStock || !validDz || !validHd || !validMin || !validName} style={{ padding: "9px 14px", fontSize: 12.5 }}>
          {busy ? "..." : saved ? "✓" : "Guardar"}
        </button>
        {!isCore && canPrice && (
          <button onClick={remove} className="btn" style={{ marginLeft: "auto", padding: "9px 12px", fontSize: 12, background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "rgb(var(--ink-rgb) / .7)" }}>
            Borrar
          </button>
        )}
      </div>
    </div>
  );
}

function AddProductForm({ onSave }: { onSave: (patch: Record<string, unknown>) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🥐");
  const [dollars, setDollars] = useState("");
  const [unit, setUnit] = useState<"dozen" | "unit">("dozen");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const validPrice = Number.isFinite(parseFloat(dollars)) && parseFloat(dollars) > 0;

  async function add() {
    if (!name.trim() || !validPrice) {
      setErr("Pon nombre y un precio válido.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const ok = await onSave({ nameEs: name.trim(), emoji: emoji.trim() || "🥐", priceCents: Math.round(parseFloat(dollars) * 100), unit, active: true });
      if (ok) {
        setName("");
        setDollars("");
        setEmoji("🥐");
        setOpen(false);
      } else setErr("No se pudo agregar.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="btn" style={{ flex: "none", border: "2px dashed rgb(var(--ink-rgb) / .3)", background: "transparent", color: "var(--terracotta)", borderRadius: 14, padding: 14, fontSize: 13.5, fontWeight: 700 }}>
        + Agregar producto
      </button>
    );
  }

  return (
    <div className="card" style={{ padding: 16, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontWeight: 700, fontSize: 14 }}>Nuevo producto</div>
      <div style={{ display: "flex", gap: 8 }}>
        <input className="field" value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="🥐" style={{ maxWidth: 60, textAlign: "center" }} />
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre (ej. Rellenas de crema)" style={{ flex: 1 }} />
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>$</span>
        <input className="field" inputMode="decimal" value={dollars} onChange={(e) => setDollars(e.target.value)} placeholder="25" style={{ maxWidth: 90 }} />
        <select className="field" value={unit} onChange={(e) => setUnit(e.target.value as "dozen" | "unit")} style={{ flex: 1 }}>
          <option value="dozen">por docena</option>
          <option value="unit">por unidad</option>
        </select>
      </div>
      {err && <div style={{ fontSize: 12, color: "var(--terracotta)" }}>{err}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={add} className="btn btn-terracotta" disabled={busy} style={{ flex: 1, padding: 12, fontSize: 13 }}>
          {busy ? "Agregando…" : "Agregar"}
        </button>
        <button onClick={() => setOpen(false)} className="btn" style={{ padding: 12, fontSize: 13, background: "transparent", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "rgb(var(--ink-rgb) / .7)" }}>
          Cancelar
        </button>
      </div>
      <div style={{ fontSize: 11, color: "var(--text-faint)" }}>Después de crearlo podrás subirle una foto tocando su imagen.</div>
    </div>
  );
}

function Stat({ value, label, dark }: { value: string; label: string; dark?: boolean }) {
  return (
    <div
      className={dark ? undefined : "card"}
      style={{
        flex: 1,
        borderRadius: 16,
        padding: "16px 14px",
        textAlign: "center",
        background: dark ? "var(--ink)" : "#fff",
        color: dark ? "var(--cream)" : undefined,
        border: dark ? "1px solid var(--ink)" : undefined,
        boxShadow: dark ? "var(--shadow-md)" : undefined,
      }}
    >
      <div className="display" style={{ fontSize: 27, lineHeight: 1, color: dark ? "var(--gold)" : "var(--terracotta)" }}>
        {value}
      </div>
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: ".08em",
          textTransform: "uppercase",
          color: dark ? undefined : "var(--text-faint)",
          opacity: dark ? 0.8 : 1,
          marginTop: 2,
        }}
      >
        {label}
      </div>
    </div>
  );
}

// Chip background/text per status 0..4.
const CHIP_BG = ["var(--cream-alt)", "var(--terracotta)", "var(--ink)", "var(--gold)", "rgb(var(--ink-rgb) / .08)"];
const CHIP_C = ["var(--terracotta)", "var(--cream)", "var(--cream)", "var(--maroon)", "rgb(var(--ink-rgb) / .5)"];

/** WhatsApp + call buttons for an order's customer phone (nothing if no phone). */
function ContactButtons({ order: o }: { order: Order }) {
  if (!o.customerPhone) return null;
  const wa = waLink(o.customerPhone, `Hola ${o.customerName}, sobre tu pedido ${o.orderNum} 🥐`);
  return (
    <>
      {wa && (
        <a href={wa} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, background: "#25D366", color: "#fff", padding: "8px 10px", fontSize: 12, fontWeight: 700 }}>
          <IconLabel name="chat" size={14}>WhatsApp</IconLabel>
        </a>
      )}
      <a href={telHref(o.customerPhone) ?? "#"} className="btn" style={{ flex: 1, background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .25)", color: "var(--ink)", padding: "8px 10px", fontSize: 12 }}>
        <IconLabel name="phone" size={14}>Llamar</IconLabel>
      </a>
    </>
  );
}

/** Shows the confirmed date (✅) if set, else the customer's preferred date (a coordinar). */
function DateLine({ order: o, mt }: { order: Order; mt: number }) {
  if (o.confirmedDate) {
    return <div style={{ color: "var(--maroon)", fontWeight: 700, marginTop: mt }}><IconLabel name="calendar" size={13}>{o.confirmedDate}<Icon name="check" size={13} stroke={2.4} /> (confirmada)</IconLabel></div>;
  }
  if (o.pickupDate) {
    return <div style={{ color: "rgb(var(--ink-rgb) / .7)", marginTop: mt }}><IconLabel name="calendar" size={13}><span>Fecha preferida: <b>{o.pickupDate}</b> (a coordinar)</span></IconLabel></div>;
  }
  return null;
}

function AdminOrderCard({ order: o, actions }: { order: Order; actions: OrderActions }) {
  const fulfillment = o.fulfillment as Fulfillment;
  const cancelled = !!o.cancelledAt;
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [editando, setEditando] = useState(false);
  const [note, setNote] = useState(o.adminNote ?? "");
  const [noteSaved, setNoteSaved] = useState(false);
  const [actionBusy, setActionBusy] = useState<"note" | "cancel" | "refund" | "date" | "invoice" | null>(null);
  const [invoiceMsg, setInvoiceMsg] = useState("");
  const [dateVal, setDateVal] = useState(o.confirmedDate ?? o.pickupDate ?? "");
  const [dateSaved, setDateSaved] = useState(false);

  useEffect(() => setNote(o.adminNote ?? ""), [o.adminNote]);
  useEffect(() => setDateVal(o.confirmedDate ?? o.pickupDate ?? ""), [o.confirmedDate, o.pickupDate]);

  async function confirmDate() {
    if (!dateVal) return;
    setActionBusy("date");
    setDateSaved(false);
    try {
      if (await actions.confirmDate(o, dateVal)) {
        setDateSaved(true);
        setTimeout(() => setDateSaved(false), 2000);
      }
    } finally {
      setActionBusy(null);
    }
  }

  async function go() {
    if (o.status === 0 && o.paymentStatus !== "paid") {
      if (!confirm(`El pedido ${o.orderNum} todavía no está pagado. ¿Empezar a hornear igual?`)) return;
    }
    setBusy(true);
    try {
      await actions.advance(o);
    } finally {
      setBusy(false);
    }
  }

  async function saveNote() {
    setActionBusy("note");
    setNoteSaved(false);
    try {
      if (await actions.saveNote(o, note)) {
        setNoteSaved(true);
        setTimeout(() => setNoteSaved(false), 2000);
      }
    } finally {
      setActionBusy(null);
    }
  }

  async function doCancel() {
    const paid = o.paymentStatus === "paid";
    const msg = paid
      ? `¿Cancelar el pedido ${o.orderNum}? Como está pagado, se reembolsará ${fmtCents(o.totalCents)} (tarjeta: automático; Zelle: a coordinar). Se avisará al cliente.`
      : `¿Cancelar el pedido ${o.orderNum}? Se avisará al cliente.`;
    if (!confirm(msg)) return;
    setActionBusy("cancel");
    try {
      await actions.cancel(o);
    } finally {
      setActionBusy(null);
    }
  }

  /**
   * La factura la manda STRIPE, no nosotros. Lo que hace este botón es
   * pedírsela: Stripe la crea con las líneas del pedido, se la manda por email
   * al cliente con los métodos de pago de la cuenta, y cuando la pagan el
   * pedido se marca pagado solo.
   */
  async function doInvoice() {
    const bloqueo = invoiceBlocker(o);
    if (bloqueo) {
      setInvoiceMsg(bloqueo);
      return;
    }
    if (!confirm(`¿Mandarle a ${o.customerEmail} la factura del pedido ${o.orderNum} por ${fmtCents(o.totalCents)}? La manda Stripe.`)) return;
    setActionBusy("invoice");
    setInvoiceMsg("");
    try {
      const err = await actions.invoice(o);
      setInvoiceMsg(err ?? "");
    } finally {
      setActionBusy(null);
    }
  }

  async function doRefund() {
    const alreadyRefunded = Math.max(0, Math.floor(Number(o.refundedCents) || 0));
    const remaining = Math.max(0, o.totalCents - alreadyRefunded);
    if (remaining <= 0) {
      alert("Este pedido ya fue reembolsado por completo.");
      return;
    }
    const input = prompt(
      `Monto a reembolsar del pedido ${o.orderNum} (máx ${fmtCents(remaining)}).\nDeja el valor para reembolsar todo, o pon un monto menor para parcial.`,
      (remaining / 100).toFixed(2)
    );
    if (input === null) return; // cancelled
    const dollars = Number(input.replace(",", "."));
    if (!Number.isFinite(dollars) || dollars <= 0) {
      alert("Monto inválido.");
      return;
    }
    const amountCents = Math.min(Math.round(dollars * 100), remaining);
    const isPartial = amountCents < remaining;
    if (!confirm(`¿Reembolsar ${fmtCents(amountCents)}${isPartial ? " (parcial)" : ""} del pedido ${o.orderNum}? Se avisará al cliente.`)) return;
    setActionBusy("refund");
    try {
      await actions.refund(o, amountCents);
    } finally {
      setActionBusy(null);
    }
  }

  return (
    <div className="card" style={{ padding: "16px 18px", flex: "none", opacity: cancelled ? 0.6 : 1 }}>
      {/* La cabecera es el botón de editar: tocar el pedido abre el pop-up.
          Sólo la cabecera y no la tarjeta entera, porque debajo viven el botón
          de avanzar, el mapa y el teléfono — una tarjeta entera clicable se
          come esos toques y abre el editor cuando querías llamar al cliente. */}
      <button
        type="button"
        onClick={() => !cancelled && setEditando(true)}
        disabled={cancelled}
        aria-label={`Editar el pedido ${o.orderNum} de ${o.customerName}`}
        style={{
          display: "block",
          width: "100%",
          textAlign: "left",
          background: "none",
          border: 0,
          padding: 0,
          font: "inherit",
          color: "inherit",
          cursor: cancelled ? "default" : "pointer",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 700, fontSize: 14, textDecoration: cancelled ? "line-through" : "none" }}>
            {o.orderNum} · {o.customerName}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
            {/* Que se vea desde la lista: un total mayorista al lado de uno
                normal, sin decir cuál es cuál, parece un error de precio. */}
            {o.wholesale && (
              <div style={{ background: "rgb(var(--accent-rgb) / .12)", color: "var(--terracotta)", border: "1px solid rgb(var(--accent-rgb) / .35)", borderRadius: 999, padding: "3px 9px", fontSize: 9.5, fontWeight: 700, letterSpacing: ".06em" }}>
                MAYORISTA
              </div>
            )}
            {cancelled ? (
              <div style={{ background: "rgb(var(--ink-rgb) / .12)", color: "rgb(var(--ink-rgb) / .7)", borderRadius: 999, padding: "4px 12px", fontSize: 11, fontWeight: 700 }}>CANCELADO</div>
            ) : (
              <div style={{ background: CHIP_BG[o.status], color: CHIP_C[o.status], borderRadius: 999, padding: "4px 12px", fontSize: 11, fontWeight: 700, letterSpacing: ".04em" }}>
                {STATUS_LABELS[o.status].toUpperCase()}
              </div>
            )}
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: "rgb(var(--ink-rgb) / .65)", margin: "6px 0 10px", display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ minWidth: 0 }}>
            {describeItems(o.items)} · <b>{fmtCents(o.totalCents)}</b> · {PAY_LABEL[o.paymentMethod] ?? o.paymentMethod}
            {o.paymentStatus === "paid" ? " ✓" : o.paymentStatus === "pending" ? " · pendiente" : o.paymentStatus === "refunded" ? " · reembolsado" : ""}
          </span>
          {!cancelled && <Icon name="edit" size={13} color="var(--terracotta)" />}
        </div>
      </button>

      {/* Una factura mandada y sin pagar es dinero esperando: tiene que verse
          desde la lista, con el enlace a la de Stripe para poder reenviarla o
          enseñársela al cliente por teléfono sin entrar a Stripe. */}
      {/* Y si NO se ha mandado, también hay que verlo. Un pedido entregado y sin
          cobrar es dinero perdido justo por no acordarse; el hueco callado era
          exactamente la forma de que se pierda. */}
      {o.wholesale && !o.stripeInvoiceId && !cancelled && o.paymentStatus !== "paid" && o.paymentStatus !== "refunded" && (
        <div style={{ background: "var(--cream-alt)", border: "1px dashed rgb(var(--ink-rgb) / .25)", borderRadius: 10, padding: "7px 10px", marginBottom: 10, fontSize: 12, color: "var(--text-faint)", fontWeight: 700 }}>
          <IconLabel name="mail" size={13}>Factura sin enviar</IconLabel>
        </div>
      )}

      {o.stripeInvoiceId && !cancelled && (
        <div style={{ background: "var(--cream-alt)", border: "1px solid rgb(var(--ink-rgb) / .12)", borderRadius: 10, padding: "7px 10px", marginBottom: 10, fontSize: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontWeight: 700, color: o.stripeInvoiceStatus === "paid" ? "rgb(var(--ink-rgb) / .6)" : "var(--terracotta)" }}>
            <IconLabel name="bookmark" size={13}>
              {o.stripeInvoiceStatus === "paid"
                ? "Factura pagada"
                : o.stripeInvoiceStatus === "void"
                  ? "Factura anulada"
                  : o.stripeInvoiceStatus === "uncollectible"
                    ? "Factura incobrable"
                    : `Factura enviada${o.stripeInvoiceSentAt ? ` el ${formatOrderDate(o.stripeInvoiceSentAt)}` : ""}, sin pagar`}
            </IconLabel>
          </span>
          {o.stripeInvoiceUrl && (
            <a href={o.stripeInvoiceUrl} target="_blank" rel="noreferrer" style={{ flex: "none", fontSize: 12, fontWeight: 700, color: "var(--terracotta)" }}>
              Verla →
            </a>
          )}
        </div>
      )}

      {/* La diferencia por cobrar tiene que verse desde la lista: es dinero que
          está fuera de la aplicación esperando a que alguien lo cobre. */}
      {(o.balanceDueCents ?? 0) > 0 && !cancelled && (
        <div style={{ background: "rgb(var(--accent-rgb) / .1)", border: "1px solid rgb(var(--accent-rgb) / .35)", borderRadius: 10, padding: "7px 10px", marginBottom: 10, fontSize: 12, fontWeight: 700, color: "var(--terracotta)" }}>
          <IconLabel name="alert" size={13}>Por cobrar {fmtCents(o.balanceDueCents ?? 0)}</IconLabel>
        </div>
      )}

      {/* Fulfillment detail */}
      {fulfillment === "delivery" && o.address ? (
        <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "10px 12px", marginBottom: 12, fontSize: 12.5 }}>
          <div style={{ fontWeight: 700 }}><IconLabel name="truck" size={14}>Delivery</IconLabel></div>
          <div style={{ color: "rgb(var(--ink-rgb) / .75)", marginTop: 2 }}>{formatAddress(o.address)}</div>
          {o.address.instructions && (
            <div style={{ color: "var(--text-faint)", fontStyle: "italic", marginTop: 2 }}>“{o.address.instructions}”</div>
          )}
          <DateLine order={o} mt={4} />
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <a href={mapsUrl(o.address)} target="_blank" rel="noreferrer" className="btn" style={{ flex: 1, background: "var(--ink)", color: "var(--cream)", padding: "8px 10px", fontSize: 12 }}>
              <IconLabel name="map" size={13}>Mapa</IconLabel>
            </a>
            <ContactButtons order={o} />
          </div>
        </div>
      ) : (
        <div style={{ background: "var(--cream-alt)", borderRadius: 12, padding: "10px 12px", marginBottom: 12, fontSize: 12.5 }}>
          <div style={{ fontWeight: 700 }}><IconLabel name="pin" size={14}>Pickup</IconLabel></div>
          <DateLine order={o} mt={2} />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <ContactButtons order={o} />
          </div>
        </div>
      )}

      {o.adminNote && !open && (
        <div style={{ fontSize: 12, color: "rgb(var(--ink-rgb) / .7)", background: "var(--cream-alt)", borderRadius: 10, padding: "8px 10px", marginBottom: 10 }}>
          <IconLabel name="note" size={13}>{o.adminNote}</IconLabel>
        </div>
      )}

      {!cancelled && o.status < 4 ? (
        <button onClick={go} className="btn btn-primary" disabled={busy} style={{ width: "100%", padding: 11, fontSize: 12.5 }}>
          {busy ? "..." : <IconLabel name={statusActionIcon(o.status, fulfillment) ?? "check"} size={14}>{statusActionLabel(o.status, fulfillment)}</IconLabel>}
        </button>
      ) : !cancelled ? (
        <div style={{ textAlign: "center", fontSize: 12, color: "var(--text-faint)", padding: 4 }}>
          ✓ {fulfillment === "delivery" ? "Entregado" : "Retirado"} — ¡a disfrutar!
        </div>
      ) : null}

      <button
        onClick={() => setOpen((v) => !v)}
        className="btn"
        style={{ width: "100%", padding: 8, fontSize: 12, background: "transparent", color: "var(--text-faint)", marginTop: 8 }}
      >
        {open ? "Ocultar gestión ▲" : "Gestionar ▾"}
      </button>

      {open && (
        <div style={{ borderTop: "1px solid rgb(var(--ink-rgb) / .1)", marginTop: 8, paddingTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Confirmar fecha {o.confirmedDate ? <Icon name="check" size={13} stroke={2.4} /> : "· a coordinar"} <HelpTip align="left" text="Pon la fecha final acordada. Al confirmarla se le avisa al cliente y, en los pedidos de delivery, se habilita el pago (hasta ese momento el delivery queda reservado sin pagar)." /></span>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input type="date" className="field" value={dateVal} onChange={(e) => setDateVal(e.target.value)} style={{ flex: 1 }} />
              <button onClick={confirmDate} className="btn btn-terracotta" disabled={actionBusy === "date" || !dateVal} style={{ padding: "9px 14px", fontSize: 12 }}>
                {actionBusy === "date" ? "..." : dateSaved ? "✓" : o.confirmedDate ? "Actualizar" : "Confirmar"}
              </button>
            </div>
            {o.pickupDate && !o.confirmedDate && (
              <div style={{ fontSize: 11, color: "var(--text-faint)", marginTop: 4 }}>Preferida del cliente: {o.pickupDate}</div>
            )}
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Nota interna <HelpTip align="left" text="Un recordatorio solo para el obrador (ej. “sin azúcar”, “llega 12:30”). El cliente no la ve." /></span>
            </div>
            <textarea
              className="field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Solo para el obrador…"
              style={{ width: "100%", resize: "vertical" }}
            />
            <button onClick={saveNote} className="btn" disabled={actionBusy === "note"} style={{ marginTop: 6, padding: "7px 14px", fontSize: 12, background: "var(--ink)", color: "var(--cream)" }}>
              {actionBusy === "note" ? "..." : noteSaved ? "✓ Guardada" : "Guardar nota"}
            </button>
          </div>
          {/* Cobrar por Stripe. La app no cobra: le pide a Stripe que mande su
              factura, con su correo, su página de pago y sus recordatorios. */}
          {o.wholesale && o.paymentStatus !== "paid" && o.paymentStatus !== "refunded" && !cancelled && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-faint)", marginBottom: 5 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  Cobrar por Stripe
                  <HelpTip align="left" text="Stripe le manda al cliente su factura por email, con los métodos de pago que tengas configurados en tu cuenta. Reutiliza el cliente que ya tienes en Stripe. Cuando la pague, este pedido se marca pagado solo." />
                </span>
              </div>
              <button
                onClick={doInvoice}
                className="btn"
                disabled={actionBusy === "invoice" || !!invoiceBlocker(o)}
                style={{ width: "100%", padding: 10, fontSize: 12.5, fontWeight: 700, background: "#fff", border: "1px solid var(--terracotta)", color: "var(--terracotta)", opacity: invoiceBlocker(o) ? 0.5 : 1 }}
              >
                {actionBusy === "invoice" ? (
                  "Pidiéndosela a Stripe…"
                ) : (
                  <IconLabel name="mail" size={14}>
                    {o.stripeInvoiceId ? "Volver a facturar" : `Enviar factura por ${fmtCents(o.totalCents)}`}
                  </IconLabel>
                )}
              </button>
              {(invoiceMsg || invoiceBlocker(o)) && (
                <div style={{ marginTop: 6, fontSize: 12, lineHeight: 1.45, color: "var(--terracotta)", fontWeight: 600 }}>
                  <IconLabel name="alert" size={12}>{invoiceMsg || invoiceBlocker(o)}</IconLabel>
                </div>
              )}
            </div>
          )}

          <div style={{ display: "flex", gap: 8 }}>
            {o.paymentStatus !== "refunded" && (
              <>
                <button onClick={doRefund} className="btn" disabled={actionBusy === "refund"} style={{ flex: 1, padding: 10, fontSize: 12, background: "#fff", border: "1px solid var(--terracotta)", color: "var(--terracotta)", fontWeight: 700 }}>
                  {actionBusy === "refund" ? "..." : "↩︎ Reembolsar"}
                </button>
                <HelpTip align="right" text="Devuelves todo o una parte. Con tarjeta el reembolso es automático por Stripe; con Zelle lo coordinas a mano. Al cliente se le avisa por email." />
              </>
            )}
            {!cancelled && (
              <>
                <button onClick={doCancel} className="btn" disabled={actionBusy === "cancel"} style={{ flex: 1, padding: 10, fontSize: 12, background: "#fff", border: "1px solid rgb(var(--ink-rgb) / .3)", color: "rgb(var(--ink-rgb) / .7)", fontWeight: 700 }}>
                  {actionBusy === "cancel" ? "..." : "✕ Cancelar"}
                </button>
                <HelpTip align="right" text="Cancela el pedido y avisa al cliente. Si estaba pagado, se reembolsa (tarjeta: automático; Zelle: a coordinar)." />
              </>
            )}
          </div>
        </div>
      )}

      {editando && (
        <EditarPedido
          order={o}
          open={editando}
          onClose={() => setEditando(false)}
          onSave={actions.edit}
          onPayment={actions.payment}
          onStatus={(status) => actions.setStatus(o, status)}
        />
      )}
    </div>
  );
}

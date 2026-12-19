"use client";

import workspaceStyles from "@/components/admin/workspaceTools.module.css";
import OrdersList, {
  type OrderListFilter,
} from "@/components/admin/OrdersList";
import { useAdminOrders } from "@/components/admin/useAdminOrders";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { useWhatsappUnread } from "@/components/admin/useWhatsappUnread";
import { useInvoiceSync } from "@/components/portal/useInvoiceSync";
import Icon from "@/components/ui/Icon";
import { usePanelNavigation } from "@/components/admin/usePanelNavigation";
import DeliveryScheduleSettings from "@/components/admin/DeliveryScheduleSettings";
import { isTestOrder } from "@/lib/kitchen";
import AdminBar, { AdminSidebar } from "@/components/admin/AdminBar";
import { GROUP_OF, MOBILE_NAV, navFor, SECTION_INFO, type Section } from "@/lib/panelNav";
import PanelTour from "@/components/admin/PanelTour";
import type { Order } from "@/lib/types";
import OrderWorkspace from "@/components/admin/OrderWorkspace";
import type { OrderWorkspaceTab } from "@/components/admin/orderWorkspaceTypes";
import { useNewAdminOrders } from "@/components/admin/useNewAdminOrders";
import { sortAdminOrders } from "@/lib/adminOrderSort";
import DeliveryQueue from "@/components/admin/DeliveryQueue";
import { awaitsHandoff, needsCoordination, needsPaymentReview } from "@/lib/adminWorkQueues";
import PendingPayments from "@/components/admin/PendingPayments";
import LaSemana from "@/components/admin/LaSemana";
import { GlobalSearchResults } from "@/components/admin/GlobalSearchResults";
import { ProductionTab, HoyTab } from "@/components/admin/DashboardOverview";

import { createCatalogActions } from "@/components/admin/actions/catalog";
import { createOrderActions } from "@/components/admin/actions/orders";
import { createCommunicationActions } from "@/components/admin/actions/communications";
import { createCustomerActions } from "@/components/admin/actions/customers";
import { createTeamActions } from "@/components/admin/actions/team";

function PanelLoading() { return <p role="status">Cargando sección…</p>; }
const CustomersWorkspace = dynamic(() => import("@/components/admin/CustomersWorkspace"), { loading: PanelLoading });
const EmailWorkspace = dynamic(() => import("@/components/admin/email/EmailWorkspace"), { loading: PanelLoading });
const EquipoTab = dynamic(() => import("@/components/admin/EquipoTab"), { loading: PanelLoading });
const RegistroTab = dynamic(() => import("@/components/admin/RegistroTab"), { loading: PanelLoading });
const ShoppingActivity = dynamic(() => import("@/components/admin/ShoppingActivity"), { loading: PanelLoading });
const PreorderInbox = dynamic(() => import("@/components/admin/PreorderInbox"), { loading: PanelLoading });
const WebsiteSales = dynamic(() => import("@/components/admin/WebsiteSales"), { loading: PanelLoading });
const FinanceOverview = dynamic(() => import("@/components/admin/accounting/FinanceOverview"), { loading: PanelLoading });
const Profitability = dynamic(() => import("@/components/admin/accounting/Profitability"), { loading: PanelLoading });
const AnalyticsWorkspace = dynamic(() => import("@/components/admin/ConversionFunnel"), { loading: PanelLoading });
const NuevoPedidoForm = dynamic(() => import("@/components/admin/ManualOrderForm").then(m => m.NuevoPedidoForm), { loading: PanelLoading });
const ProductosTab = dynamic(() => import("@/components/admin/ProductCatalog").then(m => m.ProductosTab), { loading: PanelLoading });
const NegocioTab = dynamic(() => import("@/components/admin/StoreSettings").then(m => m.NegocioTab), { loading: PanelLoading });
const PaginaTab = dynamic(() => import("@/components/admin/StoreSettings").then(m => m.PaginaTab), { loading: PanelLoading });
const PromosTab = dynamic(() => import("@/components/admin/PromotionsWorkspace").then(m => m.PromosTab), { loading: PanelLoading });

const WhatsAppInbox = dynamic(
  () => import("@/components/admin/WhatsAppInbox"),
  {
    loading: () => <p>Cargando WhatsApp…</p>,
  },
);
const AccountingWorkspace = dynamic(
  () => import("@/components/admin/accounting/AccountingWorkspace"),
  { loading: () => <p>Cargando recetas y costos…</p> },
);
const ExpenseWorkspace = dynamic(
  () => import("@/components/admin/accounting/ExpenseWorkspace"),
  { loading: () => <p>Cargando gastos…</p> },
);

type StatusFilter = OrderListFilter;

export default function AdminPage() {
  const { user, profile, loading, isAdmin, isEditor, isStaff, getToken } =
    useAuth();
  const router = useRouter();
  const orderFeed = useAdminOrders(user?.uid, isAdmin);
  const ordersRaw = orderFeed.orders;
  const whatsappUnread = useWhatsappUnread(isAdmin);
  const [notas, setNotas] = useState<Record<string, string>>({});
  const ready = orderFeed.ready;
  const [preorderCount, setPreorderCount] = useState(0);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedOrderTab, setSelectedOrderTab] =
    useState<OrderWorkspaceTab>("pedido");
  const openOrderId = (id: string, tab: OrderWorkspaceTab = "pedido") => {
    setSelectedOrderTab(tab);
    setSelectedOrderId(id);
  };
  const openOrder = (order: Order, tab: OrderWorkspaceTab = "pedido") =>
    openOrderId(order.id, tab);
  // Editors land on the only domain they have: the catalog.
  const [section, setSection, navigationReady, anchor] = usePanelNavigation(
    isEditor,
    profile ? user?.uid : undefined,
  );
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (contentRef.current && anchor !== "reparto") contentRef.current.scrollTop = 0;
  }, [section, anchor]);
  const invoiceSync = useInvoiceSync(
    ordersRaw,
    isAdmin &&
      !selectedOrderId &&
      ["hoy", "pedidos", "pagos", "ventas"].includes(section),
  );
  // Global search (jump to an order/customer from anywhere) + seeds that pre-fill
  // the per-tab search boxes when a result is picked. `n` is a nonce so picking
  // the same result twice still re-triggers the effect.
  const [gq, setGq] = useState("");
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const showProfit = section === "rentabilidad";
  useEffect(() => {
    if (section !== "clientes" || anchor) setCustomerSeed(null);
    setGlobalSearchOpen(false);
    setGq("");
  }, [section, anchor]);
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
  const [customerSeed, setCustomerSeed] = useState<{
    q: string;
    n: number;
  } | null>(null);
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
    () =>
      ordersRaw.map((o) =>
        notas[o.id] ? { ...o, adminNote: notas[o.id] } : o,
      ),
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

  const { productActions, saveConfig } = createCatalogActions(getToken);
  const { verifyPayment, createManualOrder, orderActions } =
    createOrderActions(getToken);
  const { correosActions, textActions } =
    createCommunicationActions(getToken);
  const { couponActions, badgeActions, customerMetaActions } =
    createCustomerActions(getToken);
  const { teamActions, accountActions, auditActions } =
    createTeamActions(getToken);

  // Keep task badges aligned with the operational lists, excluding test orders.
  const realOrders = orders.filter((o) => !isTestOrder(o, o.adminNote || ""));
  const toCoordinateCount = realOrders.filter(needsCoordination).length;
  const paymentCount = realOrders.filter(needsPaymentReview).length;
  const deliveryCount = realOrders.filter(awaitsHandoff).length;
  const sectionBadge = (s: Section) =>
    s === "whatsapp"
      ? whatsappUnread
      : s === "pedidos"
        ? toCoordinateCount
        : s === "solicitudes"
          ? preorderCount
          : s === "pagos"
            ? paymentCount
            : s === "entregas" ? deliveryCount : 0;
  // The bar an editor sees is a different shape, so every lookup goes through it.
  const nav = navFor(isEditor);
  const activeGroup = isEditor ? section : GROUP_OF[section];
  const groupMeta = nav.find((g) => g.key === activeGroup) ?? nav[0];

  return (
    <>
      {user && (
        <PanelTour role={isEditor ? "editor" : "admin"} uid={user.uid} />
      )}
      <div className="admin-workspace">
        <AdminSidebar
          nav={nav}
          hash={anchor}
          section={section}
          badgeOf={sectionBadge}
          onPick={setSection}
        />
        <div className={`admin-main ${workspaceStyles.main}`}>
          <header className="admin-header">
            <div>
              <span className="admin-eyebrow">NOT. / {section === "hoy" || isEditor ? "Panel" : groupMeta.label}</span>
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
                    setGlobalSearchOpen(false);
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

          {isAdmin && section === "hoy" && unreadOrders.length > 0 && (
            <div className={workspaceStyles.newOrdersNotice} role="status">
              <span style={{ flex: 1 }}>
                <strong>
                  {unreadOrders.length}{" "}
                  {unreadOrders.length === 1
                    ? "pedido nuevo"
                    : "pedidos nuevos"}
                </strong>
                <small style={{ display: "block" }}>
                  Sin abrir en este dispositivo
                </small>
              </span>
              <button
                className="btn btn-primary"
                onClick={() => openOrder(unreadOrders[0])}
              >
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
                  Hay más pedidos activos o por cobrar pendientes de cargar. Los
                  contadores y las listas todavía son parciales.
                </p>
                <button className="btn" onClick={orderFeed.loadMoreWork}>
                  Cargar más pedidos pendientes
                </button>
              </div>
            )}
            <PreorderInbox
              visible={section === "solicitudes"}
              expanded={section === "solicitudes"}
              onOrders={() => { setOrderSeed({ q: "", filter: "all", n: Date.now() }); setSection("pedidos"); }}
              onCountChange={setPreorderCount}
              onNewOrder={() => setManualOpenNonce((n) => n + 1)}
            />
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
                No pudimos actualizar algunas facturas desde Stripe. Volveremos
                a intentarlo automáticamente.
              </div>
            )}
            {!ready ? (
              <div
                style={{ display: "grid", placeItems: "center", padding: 30 }}
              >
                <div className="spinner" />
              </div>
            ) : (
              <>
                {section === "hoy" ? (
                  <HoyTab
                    orders={orders}
                    salesState={!isAdmin || orderFeed.error ? "unavailable" : orderFeed.hasMoreHistory || orderFeed.incompleteWork ? "partial" : "complete"}
                    go={setSection}
                    onNewOrder={() => setManualOpenNonce(Date.now())}
                    preorderCount={preorderCount}
                    whatsappUnread={whatsappUnread}
                    onOrdersView={(filter) => { setOrderSeed({ q: "", filter, n: Date.now() }); setSection("pedidos"); }}
                  />
                ) : section === "pedidos" ? (
                  <>
                    <OrdersList
                      orders={orders}
                      unread={newOrderState.unread}
                      onOpen={openOrder}
                      seed={orderSeed}
                      historyIncomplete={orderFeed.hasMoreHistory}
                    />
                    <div className="card" style={{ padding: 16 }}>
                      <p>
                        Los pedidos activos y por cobrar se consultan sin límite
                        de antigüedad. El historial cerrado se carga por
                        páginas.
                      </p>
                      {orderFeed.hasMoreHistory ? (
                        <button
                          className="btn"
                          disabled={orderFeed.historyBusy}
                          onClick={() => void orderFeed.loadHistory()}
                        >
                          {orderFeed.historyBusy
                            ? "Cargando…"
                            : "Cargar 100 pedidos anteriores"}
                        </button>
                      ) : (
                        <small>Fin del historial cargado.</small>
                      )}
                    </div>
                  </>
                ) : section === "produccion" ? (
                  <ProductionTab onOpenOrder={openOrderId} />
                ) : section === "entregas" ? (
                  <DeliveryQueue orders={orders} onOpen={openOrder} />
                ) : section === "costos" ? (
                  <AccountingWorkspace costsOnly />
                ) : section === "finanzas" || section === "saldos" ? (
                  <FinanceOverview key={section} balances={section === "saldos"} go={setSection} />
                ) : section === "gastos" ? (
                  <ExpenseWorkspace addExpense={anchor === "nuevo-gasto"} onBalances={() => setSection("saldos")} onCosts={() => setSection("costos")} onSales={() => setSection("ventas")} />
                ) : section === "analitica" ? (
                  <AnalyticsWorkspace
                    onOrders={() => { setOrderSeed({ q: "", filter: "all", n: Date.now() }); setSection("pedidos"); }}
                    onPayments={() => setSection("pagos")}
                    onSales={() => setSection("ventas")}
                  />
                ) : section === "solicitudes" ? null : section === "ventas" || showProfit ? (
                  <>
                    {isAdmin && <div role="group" aria-label="Informe de ventas" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button className={showProfit ? "btn" : "btn btn-primary"} aria-pressed={!showProfit} onClick={() => setSection("ventas")}>Ventas</button>
                      <button className={showProfit ? "btn btn-primary" : "btn"} aria-pressed={showProfit} onClick={() => setSection("rentabilidad")}>Rentabilidad</button>
                    </div>}
                    {(!showProfit || orderFeed.hasMoreHistory) && <div className="card" role="status" style={{ padding: 16 }}>
                      {showProfit ? <p>Amplía el historial para calcular el punto de equilibrio con todos los pedidos.</p> : <p>
                        {orderFeed.hasMoreHistory || orderFeed.incompleteWork
                          ? "Vista parcial: las cifras y el CSV incluyen únicamente los pedidos cargados. Amplía el historial para revisar ventas anteriores."
                          : "Historial cargado completo. Las cifras corresponden a los pedidos gestionados en este panel."}
                      </p>}
                      {orderFeed.hasMoreHistory && (
                        <button
                          className="btn"
                          disabled={orderFeed.historyBusy}
                          onClick={() => void orderFeed.loadHistory()}
                        >
                          {orderFeed.historyBusy
                            ? "Cargando…"
                            : "Cargar 100 pedidos anteriores"}
                        </button>
                      )}
                    </div>}
                    {isAdmin && showProfit ? <Profitability
                      key={user?.uid}
                      orders={realOrders}
                      partial={!ready || !!orderFeed.error || orderFeed.hasMoreHistory || orderFeed.incompleteWork}
                      onOpenPayment={id => openOrderId(id, "pago")}
                      onExpenses={() => setSection("gastos")}
                      onCosts={() => setSection("costos")}
                    /> : <WebsiteSales
                      orders={realOrders}
                      onOpen={(order) => openOrder(order, "pago")}
                      onAnalytics={() => setSection("analitica")}
                    />}
                  </>
                ) : section === "pagos" ? (
                  <PendingPayments
                    orders={realOrders}
                    partial={!ready || !!orderFeed.error || orderFeed.hasMoreHistory || orderFeed.incompleteWork}
                    loadMore={orderFeed.hasMoreHistory ? () => void orderFeed.loadHistory() : undefined}
                    loading={orderFeed.historyBusy}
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
                  <PaginaTab
                    textActions={textActions}
                    onSaveConfig={productActions.saveConfig}
                  />
                ) : section === "promos" ? (
                  <PromosTab
                    couponActions={couponActions}
                    onEmail={() => setSection("email")}
                    canPrice={isAdmin}
                  />
                ) : section === "negocio" ? (
                  <NegocioTab anchor={anchor} onTab={hash => setSection("negocio", hash)} onSave={productActions.saveConfig} />
                ) : section === "equipo" ? (
                  <EquipoTab actions={teamActions} meUid={user?.uid ?? ""} />
                ) : section === "whatsapp" ? (
                  <WhatsAppInbox
                    orders={orders}
                    onOpenOrder={openOrderId}
                    orderWorkspaceOpen={!!selectedOrderId}
                  />
                ) : section === "email" && isAdmin ? (
                  <EmailWorkspace correosActions={correosActions} />
                ) : section === "registro" ? (
                  <RegistroTab actions={auditActions} />
                ) : (
                  <>
                    {orderFeed.hasMoreHistory && (
                      <div className="card" style={{ padding: 16 }}>
                        <p>
                          Las fichas y sus importes reflejan los pedidos
                          cargados. Amplía el historial para incluir compras
                          anteriores.
                        </p>
                        <button
                          className="btn"
                          disabled={orderFeed.historyBusy}
                          onClick={() => void orderFeed.loadHistory()}
                        >
                          {orderFeed.historyBusy
                            ? "Cargando…"
                            : "Cargar más historial de clientes"}
                        </button>
                      </div>
                    )}
                    <CustomersWorkspace
                      anchor={anchor} onTab={hash => setSection("clientes", hash)}
                      loadHistory={orderFeed.hasMoreHistory ? () => void orderFeed.loadHistory() : undefined}
                      partial={!ready || !!orderFeed.error || orderFeed.hasMoreHistory || orderFeed.incompleteWork}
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
            {isAdmin && ["hoy", "pedidos", "solicitudes"].includes(section) && (
              <ShoppingActivity onOrders={() => { setOrderSeed({ q: "", filter: "all", n: Date.now() }); setSection("pedidos"); }} onPayments={() => setSection("pagos")} />
            )}
          </div>

          {isAdmin && (
            <NuevoPedidoForm
              showTrigger={false}
              listCustomers={customerMetaActions.list}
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
                section === "whatsapp"
                  ? () => setSelectedOrderId(null)
                  : undefined
              }
              onViewed={newOrderState.markSeen}
              actions={orderActions}
              onVerify={verifyPayment}
              onClose={() => setSelectedOrderId(null)}
            />
          )}
          <AdminBar
            nav={nav}
            hash={anchor}
            section={section}
            shortcuts={isEditor ? nav.map(g => ({ key: g.sections[0].key, label: g.label, icon: g.icon })) : MOBILE_NAV}
            badgeOf={sectionBadge}
            onPick={setSection}
          />
        </div>
      </div>
    </>
  );
}


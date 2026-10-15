"use client";
import { useState } from "react";
import Icon, { IconLabel } from "@/components/ui/Icon";
import { BUILTIN_BADGES } from "@/lib/badges";
import { whatsappOrderActive, whatsappOrderDue, type WhatsappCustomerContext } from "@/lib/whatsappCustomer";
import { normalizeWhatsappPhone } from "@/lib/whatsappWorkspace";
import WhatsAppCustomerEditor, { type CustomerEditDraft, type CustomerEditValues } from "./WhatsAppCustomerEditor";
import styles from "./whatsappInbox.module.css";

const money = (cents: number) => new Intl.NumberFormat("es-US", { style: "currency", currency: "USD" }).format(cents / 100);
const date = (value: string | null) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" }) : "Por confirmar";
const kind = { account: "Cuenta de cliente", guest: "Compra como invitado", manual: "Cliente sin cuenta", order: "Datos del pedido" };
export default function WhatsAppCustomerCard({ data, loading, error, saving, busy, linkedOrderId, onRefresh, onSelect, onOpenOrder, onLinkOrder, onFindOrder, editDraft, onEditDraft, onSave }: {
  data: WhatsappCustomerContext | null; loading: boolean; error: string; saving: boolean; busy: boolean; linkedOrderId?: string | null;
  onRefresh: () => void; onSelect: (key: string) => void; onOpenOrder: (id: string) => void; onLinkOrder: (id: string) => void; onFindOrder: () => void;
  editDraft?: CustomerEditDraft; onEditDraft: (draft: CustomerEditDraft | null) => void; onSave: (patch: Partial<CustomerEditValues>) => Promise<void>;
}) {
  const [filter, setFilter] = useState("active"), [choosing, setChoosing] = useState(false);
  const profile = data?.profile;
  const editing = !!editDraft && !!profile && profile.kind !== "order" && !profile.deleted;
  const orders = data?.orders || [], active = orders.filter(whatsappOrderActive), pending = orders.filter(o => whatsappOrderDue(o) > 0);
  const shown = filter === "active" ? (active.length ? active : orders) : filter === "due" ? pending : orders;
  const choose = (key: string) => { setChoosing(false); onSelect(key); };
  return <div className={styles.customerCard}>
    {error && !editing && <div className={styles.panelError} role="alert">{error}<button className={styles.textButton} onClick={onRefresh} disabled={loading}>Volver a cargar la ficha</button></div>}
    {loading && !data && <p className={styles.hint} role="status">Buscando su ficha y sus pedidos…</p>}
    {data && !data.candidates.length && <div className={styles.customerEmpty}><Icon name="user" size={28} /><strong>Todavía no encontramos una ficha</strong><p>{linkedOrderId ? "El pedido vinculado ya no está disponible y no encontramos una ficha con este teléfono. Revisa el pedido de esta conversación." : "No encontramos una ficha con este teléfono de WhatsApp. Si compró con otro número, vincula su pedido para ver sus datos."}</p><button className={styles.primaryButton} onClick={onFindOrder}>{linkedOrderId ? "Revisar pedido vinculado" : "Buscar y vincular un pedido"}</button></div>}
    {data && ((!profile && data.candidates.length > 0) || choosing) && <>
      <p className={styles.hint}>{data.candidates.length > 1 ? "Este número aparece en varias fichas. Confirma a quién estás atendiendo para ver sus pedidos por separado." : "Confirma qué ficha corresponde a esta conversación."}</p>
      <div className={styles.customerChoices}>{data.candidates.map(c => <button key={c.key} disabled={saving} onClick={() => choose(c.key)} aria-label={`Elegir perfil de ${c.name}`}><span><strong>{c.name}</strong><small>{c.email || c.phone}</small><small>{kind[c.kind]}</small></span><Icon name="chevronRight" /></button>)}</div>
      {profile && <button className={styles.textButton} onClick={() => setChoosing(false)}>Volver a la ficha actual</button>}
    </>}
    {profile && !choosing && <>
      <div className={styles.customerIdentity}><span className={styles.customerAvatar} aria-hidden="true">{profile.name.slice(0, 1).toUpperCase()}</span><div><strong>{profile.name}</strong><span>{kind[profile.kind]}{profile.deleted ? " · Cuenta eliminada" : ""}</span><small>{data?.selection === "linked_order" ? `Cliente del pedido ${data.linkedOrder?.orderNum || "vinculado"}` : data?.selection === "confirmed" ? "Perfil seleccionado por el equipo" : "Coincidencia por teléfono"}</small></div></div>
      {profile.kind !== "order" && !profile.deleted && (editDraft ? <WhatsAppCustomerEditor draft={editDraft} saving={saving} error={error} onChange={onEditDraft} onSave={onSave} onCancel={() => onEditDraft(null)} /> : <button className={styles.primaryButton} disabled={saving} onClick={() => { const values = { name: profile.name, phone: profile.phone, email: profile.email, note: profile.note, badges: profile.badges }; onEditDraft({ original: values, values }); }}><IconLabel name="edit">Editar datos, nota y etiquetas</IconLabel></button>)}
      {!editing && <>
      <div className={styles.customerStats}><div><strong>{data!.summary.count}</strong><span>Pedidos</span></div><div><strong>{data!.summary.active}</strong><span>Activos</span></div><div><strong>{money(data!.summary.dueCents)}</strong><span>Por cobrar</span></div></div>
      {data!.limited && <p className={styles.hint}>El historial es amplio. Los importes corresponden a los pedidos encontrados en esta consulta.</p>}
      <dl className={styles.customerContact}><div><dt>WhatsApp</dt><dd>{data!.phone || "Sin teléfono registrado"}</dd></div>{profile.phone && normalizeWhatsappPhone(profile.phone) !== normalizeWhatsappPhone(data!.phone) && <div><dt>Teléfono guardado</dt><dd>{profile.phone}</dd></div>}<div><dt>Email</dt><dd>{profile.email || "Sin email registrado"}</dd></div>{profile.locale && <div><dt>Idioma</dt><dd>{profile.locale === "es" ? "Español" : "English"}</dd></div>}{profile.since && <div><dt>Cliente desde</dt><dd>{new Date(profile.since).toLocaleDateString("es", { month: "short", year: "numeric" })}</dd></div>}</dl>
      {profile.badges.length > 0 && <div className={styles.customerTags}>{profile.badges.map(b => <span key={b}>{BUILTIN_BADGES.find(v => v.id === b)?.label || b.replace(/-/g, " ")}</span>)}</div>}
      {profile.note && <div className={styles.customerNote}><strong>Nota interna del equipo</strong><p>{profile.note}</p></div>}
      {data!.candidates.length > 1 && <button className={styles.textButton} disabled={saving} onClick={() => setChoosing(true)}>Cambiar perfil de esta conversación</button>}
      <div className={styles.customerOrderHead}><h4>Sus pedidos</h4><button className={styles.iconButton} aria-label="Actualizar ficha del cliente" title="Actualizar ficha" disabled={loading || saving} onClick={onRefresh}><Icon name="undo" size={18} /></button></div>
      <div className={styles.customerFilters} aria-label="Filtrar pedidos del cliente">{[["active", active.length ? `Activos (${active.length})` : "Recientes"], ["due", `Por cobrar (${pending.length})`], ["all", "Todos"]].map(([key, label]) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div>
      <div className={styles.customerOrders}>{shown.map(order => <article key={order.id} className={styles.customerOrder}>
        <div className={styles.customerOrderTitle}><strong>{order.orderNum}</strong><span>{order.cancelledAt ? "Cancelado" : ["Recibido", "En preparación", "Listo", "En reparto", "Entregado"][order.status] || "Pendiente"}</span></div>
        <p>{order.fulfillment === "delivery" ? "Entrega" : "Recogida"} · {date(order.confirmedDate || order.pickupDate)}{!order.confirmedDate && order.pickupDate ? " · Fecha solicitada" : ""}</p>
        <p>{order.items.map(item => `${item.qty} ${item.unit === "dozen" ? "doc." : "ud."} × ${item.name}`).join(" · ") || "Ver productos en el pedido"}</p>
        <div className={styles.customerOrderPayment}><strong>{money(order.totalCents)}</strong><span>{order.paymentStatus === "refunded" ? "Reembolsado" : whatsappOrderDue(order) > 0 ? `Por cobrar ${money(whatsappOrderDue(order))}` : order.paymentStatus === "paid" ? "Pagado" : order.cancelledAt ? "Cancelado" : "Sin saldo pendiente"}</span></div>
        <div className={styles.customerOrderActions}><button onClick={() => onOpenOrder(order.id)} aria-label={`Abrir pedido ${order.orderNum}`}><IconLabel name="box">Abrir pedido</IconLabel></button><button disabled={busy || order.id === linkedOrderId} onClick={() => onLinkOrder(order.id)} aria-label={`Usar pedido ${order.orderNum} en esta conversación`}><IconLabel name={order.id === linkedOrderId ? "check" : "plus"}>{order.id === linkedOrderId ? "Vinculado" : "Usar en el chat"}</IconLabel></button></div>
      </article>)}</div>
      {!shown.length && <p className={styles.hint}>No hay pedidos en esta vista.</p>}
      </>}
    </>}
    {saving && <p className={styles.hint} role="status">Guardando ficha…</p>}
  </div>;
}

import type { IconName } from "@/components/ui/Icon";
import type { UserRole } from "./types";

type WorkRole = Exclude<UserRole, "customer">;
type WorkLink = { href: string; icon: IconName; es: string; en: string; descriptionEs: string; descriptionEn: string };
export function isWorkAccount(role: UserRole | undefined): role is WorkRole {
  return role === "admin" || role === "editor" || role === "kitchen" || role === "driver";
}
// Navigation only: destination pages and APIs remain responsible for permissions.
export function accountWorkspace(role: UserRole | undefined, en: boolean) {
  if (!isWorkAccount(role)) return null;
  const links: Record<WorkRole, WorkLink[]> = {
    admin: [
      { href: "/app/admin?s=whatsapp", icon: "whatsapp", es: "WhatsApp", en: "WhatsApp", descriptionEs: "Conversaciones y atención", descriptionEn: "Conversations and support" },
      { href: "/app/admin?s=pedidos", icon: "box", es: "Pedidos", en: "Orders", descriptionEs: "Fechas, estados y cambios", descriptionEn: "Dates, status and changes" },
      { href: "/app/admin?s=pagos", icon: "card", es: "Cobros pendientes", en: "Pending payments", descriptionEs: "Zelle, facturas y saldos", descriptionEn: "Zelle, invoices and balances" },
      { href: "/app/obrador", icon: "medialuna", es: "Obrador", en: "Kitchen", descriptionEs: "Preparar, hornear y entregar", descriptionEn: "Prepare, bake and fulfill" },
      { href: "/app/admin?s=clientes", icon: "user", es: "Clientes", en: "Customers", descriptionEs: "Fichas e historial", descriptionEn: "Profiles and history" },
      { href: "/app/admin?s=disponibilidad", icon: "calendar", es: "Calendario y reparto", en: "Schedule and delivery", descriptionEs: "Apertura, días y franjas", descriptionEn: "Opening, days and time slots" },
      { href: "/app/admin?s=productos", icon: "store", es: "Productos", en: "Products", descriptionEs: "Precios y disponibilidad", descriptionEn: "Prices and availability" },
      { href: "/app/admin?s=negocio", icon: "settings", es: "Configuración", en: "Settings", descriptionEs: "Ajustes del negocio", descriptionEn: "Business settings" },
    ],
    editor: [
      { href: "/app/admin?s=productos", icon: "store", es: "Productos", en: "Products", descriptionEs: "Fotos y catálogo", descriptionEn: "Photos and catalog" },
      { href: "/app/admin?s=pagina", icon: "edit", es: "Contenido web", en: "Website content", descriptionEs: "Textos, fotos e idiomas", descriptionEn: "Copy, photos and languages" },
      { href: "/app/admin?s=promos", icon: "tag", es: "Promociones", en: "Promotions", descriptionEs: "Contenido promocional", descriptionEn: "Promotional content" },
    ],
    kitchen: [{ href: "/app/obrador", icon: "medialuna", es: "Abrir obrador", en: "Open kitchen", descriptionEs: "Producción y pedidos por preparar", descriptionEn: "Production and orders to prepare" }],
    driver: [{ href: "/app/driver", icon: "truck", es: "Mis entregas", en: "My deliveries", descriptionEs: "Ruta y pedidos asignados", descriptionEn: "Route and assigned orders" }],
  };
  const labels = { admin: en ? "Administrator" : "Administración", editor: en ? "Editor" : "Edición", kitchen: en ? "Kitchen" : "Obrador", driver: en ? "Delivery" : "Reparto" };
  return { role, label: labels[role], home: role === "kitchen" ? "/app/obrador" : role === "driver" ? "/app/driver" : "/app/admin", links: links[role].map(l => ({ href: l.href, icon: l.icon, label: en ? l.en : l.es, description: en ? l.descriptionEn : l.descriptionEs })) };
}

import { ALIAS_DE_SECCION, EDITOR_SECTIONS, GROUP_OF, NAV, SECTION_INFO, type Section } from "./panelNav";

const words = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const TASKS: { section: Section; label: string; keywords: string; hash?: string }[] = [
  { section: "finanzas", label: "Resumen financiero del mes", keywords: "finanzas contabilidad balance resultado ingresos gastos" },
  { section: "saldos", label: "Consultar banco y efectivo", keywords: "saldos caja saldo dinero cuenta referencias seguimiento" },
  { section: "rentabilidad", label: "Revisar rentabilidad y márgenes", keywords: "margen ganancia beneficio resultado costos producto equilibrio" },
  { section: "clientes", label: "Consultar mayoristas", keywords: "clientes mayorista plazos empresas", hash: "mayoristas" },
  { section: "clientes", label: "Revisar recompra y fidelización", keywords: "clientes recurrentes ticket frecuencia", hash: "recompra" },
  { section: "whatsapp", label: "Atender WhatsApp y activar avisos al móvil", keywords: "whatsapp mensajes conversacion bandeja movil telefono notificaciones push twilio" },
  { section: "ventas", label: "Consultar ventas de la tienda", keywords: "ventas ingresos contabilidad comisiones devoluciones descuentos informes csv" },
  { section: "gastos", label: "Registrar gastos y revisar facturas por pagar", keywords: "gastos gasto egreso compra compras proveedor proveedores recibo comprobante factura facturas pagar pendiente vencimiento alquiler servicios ingredientes contabilidad" },
  { section: "analitica", label: "Consultar métricas y campañas de la web", keywords: "analitica analytics metricas visitas sesiones conversion embudo canales fuentes dispositivos campanas facebook instagram marketplace trafico estadisticas" },
  { section: "costos", label: "Calcular recetas y costos", keywords: "ingrediente ingredientes receta recetas costo costos masa medialuna docena packaging caja cajas sticker stickers envase margen rendimiento" },
  { section: "entregas", label: "Entregar pedidos listos y en reparto", keywords: "entregar entregas reparto salida domicilio retirar retiro listo listos" },
  { section: "produccion", label: "Planificar producción y abrir el obrador", keywords: "produccion horno hornear preparar obrador congeladas unidades planificar" },
  { section: "disponibilidad", label: "Abrir o cerrar la tienda", keywords: "abrir cerrar tienda abierta cerrada pausar ventas horarios calendario disponibilidad", hash: "disponibilidad" },
  { section: "productos", label: "Cambiar precios y productos", keywords: "cambiar precio precios catalogo foto stock agotado minimo mayorista" },
  { section: "equipo", label: "Invitar o dar acceso al equipo", keywords: "equipo acceso usuario invitar invitacion email correo rol permisos obrador" },
  { section: "disponibilidad", label: "Configurar días de reparto y excepciones", keywords: "envio entrega reparto franja horario calendario excepcion excepciones fin semana sabado domingo", hash: "reparto" },
  { section: "negocio", label: "Datos de cobro y límites", keywords: "zelle correo titular cuenta capacidad limite produccion costo envio retiro negocio" },
  { section: "solicitudes", label: "Atender solicitudes de la web", keywords: "formulario prepedido solicitud solicitudes consulta contacto" },
  { section: "pagina", label: "Editar textos y fotos de la web", keywords: "pagina portada texto foto imagen galeria idioma contenido web" },
  { section: "pagos", label: "Revisar Zelle y facturas pendientes", keywords: "pago pagar cobro cobrar zelle comprobante transferencia verificar factura stripe falso repetido" },
  { section: "pedidos", label: "Gestionar pedidos y facturas", keywords: "pedido nuevo manual factura facturar cancelar reembolso confirmar fecha franja manana mediodia" },
  { section: "email", label: "Configurar correos automáticos", keywords: "correo email automatico automatizaciones carrito avisos notificaciones historial destinatarios resumen semanal", hash: "automaticos" },
  { section: "email", label: "Gestionar campañas de correo", keywords: "marketing email newsletter campana anuncio idioma enviar programar entrega apertura clic", hash: "campanas" },
  { section: "email", label: "Consultar suscriptores", keywords: "marketing email newsletter suscriptor bajas", hash: "suscriptores" },
  { section: "promos", label: "Crear cupones y promociones", keywords: "cupon descuento promocion promo" },
];

export function panelSearch(query: string, editor: boolean) {
  const terms = words(query).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const match = (value: string) => terms.every(term => words(value).includes(term));
  const tasks = TASKS.map(t => editor && t.section === "productos" ? { ...t, label: "Editar productos y fotos", keywords: "producto productos catalogo foto stock disponibilidad" } : t).filter(t => (!editor || EDITOR_SECTIONS.has(t.section)) && match(`${t.label} ${t.keywords}`));
  const covered = new Set(tasks.map(t => t.section));
  const sections = (Object.keys(SECTION_INFO) as Section[])
    .filter(s => !covered.has(s) && (!editor || EDITOR_SECTIONS.has(s)) && match(`${SECTION_INFO[s].title} ${SECTION_INFO[s].desc}`))
    .map(section => ({ section, label: SECTION_INFO[section].title, hash: undefined }));
  return [...tasks, ...sections].slice(0, 5).map(t => ({
    ...t,
    description: `${NAV.find(g => g.key === GROUP_OF[t.section])!.label} › ${SECTION_INFO[t.section].title}`,
  }));
}

/** Invalid or unauthorized bookmarks always resolve to a permitted section. */
export function resolvePanelSection(value: string | null, editor: boolean, hash = ""): Section {
  if (!editor && ((value === "hoy" && hash === "#disponibilidad") || (value === "negocio" && hash === "#reparto"))) return "disponibilidad";
  const candidate = (value && (ALIAS_DE_SECCION[value] ?? value)) as Section;
  if (!Object.hasOwn(GROUP_OF, candidate) || (editor && !EDITOR_SECTIONS.has(candidate))) return editor ? "productos" : "hoy";
  return candidate;
}



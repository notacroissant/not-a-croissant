import type { IconName } from "@/components/ui/Icon";

export const PANEL_NAVIGATION_EVENT = "nac-panel-navigation";

/**
 * Cómo está repartido el panel: qué secciones hay y en qué grupo vive cada una.
 *
 * Vive fuera de la pantalla —y no dentro de page.tsx, que es donde estaba—
 * porque el reparto es una decisión que se puede equivocar en silencio: una
 * sección sin grupo, un alias que apunta a un nombre que ya no existe, o un
 * grupo con cinco pastillas que no caben en un teléfono. Aquí se puede probar
 * sin abrir un navegador (ver panelNav.test.ts), y la Ayuda puede leer las
 * secciones de verdad en vez de una lista copiada a mano.
 */

export type Section =
  | "hoy"
  | "produccion"
  | "entregas"
  | "costos"
  | "pedidos"
  | "solicitudes"
  | "whatsapp"
  | "clientes"
  | "pagos"
  | "finanzas"
  | "saldos"
  | "rentabilidad"
  | "ventas"
  | "gastos"
  | "analitica"
  | "email"
  | "productos"
  | "disponibilidad"
  | "pagina"
  | "promos"
  | "negocio"
  | "equipo"
  | "registro";

/** Sections are grouped by the job being done, with stable keys for saved links. */
export type NavItem<S extends string = Section> = { key: S; label: string; links?: { label: string; hash: string }[] };
export const NAV: { key: string; label: string; icon: IconName; sections: NavItem[] }[] = [
  { key: "hoy", label: "Hoy", icon: "home", sections: [{ key: "hoy", label: "Hoy" }] },
  { key: "operaciones", label: "Operaciones", icon: "box", sections: [
    { key: "pedidos", label: "Pedidos" }, { key: "pagos", label: "Cobros pendientes" },
    { key: "produccion", label: "Obrador" }, { key: "entregas", label: "Entregas y retiros" },
    { key: "disponibilidad", label: "Calendario y apertura" },
  ] },
  { key: "cuentas", label: "Finanzas", icon: "bank", sections: [
    { key: "finanzas", label: "Resumen financiero" }, { key: "ventas", label: "Ventas" },
    { key: "gastos", label: "Gastos y facturas" }, { key: "rentabilidad", label: "Rentabilidad" },
    { key: "saldos", label: "Banco y efectivo" }, { key: "costos", label: "Recetas y costos" },
  ] },
  { key: "clientes", label: "Clientes", icon: "user", sections: [
    { key: "clientes", label: "Directorio", links: [
      { label: "Mayoristas", hash: "mayoristas" }, { label: "Recompra", hash: "recompra" },
    ] },
    { key: "whatsapp", label: "WhatsApp" }, { key: "solicitudes", label: "Consultas web" },
  ] },
  { key: "tienda", label: "Tienda online", icon: "store", sections: [
    { key: "productos", label: "Productos y precios" }, { key: "pagina", label: "Contenido web" },
    { key: "promos", label: "Promociones" }, { key: "analitica", label: "Analítica web" },
  ] },
  { key: "email", label: "Comunicación", icon: "mail", sections: [
    { key: "email", label: "Resumen de correo", links: [
      { label: "Automáticos e historial", hash: "automaticos" },
      { label: "Campañas", hash: "campanas" }, { label: "Suscriptores", hash: "suscriptores" },
    ] },
  ] },
  { key: "ajustes", label: "Configuración", icon: "settings", sections: [
    { key: "negocio", label: "Negocio y pagos", links: [
      { label: "Entrega y retiro", hash: "entrega" }, { label: "Capacidad y cierre", hash: "capacidad" },
      { label: "Integraciones y copias", hash: "copias" },
    ] },
    { key: "equipo", label: "Equipo y permisos" }, { key: "registro", label: "Actividad" },
  ] },
];

export const MOBILE_NAV: { key: Section; label: string; icon: IconName }[] = [
  { key: "hoy", label: "Hoy", icon: "home" },
  { key: "pedidos", label: "Pedidos", icon: "box" },
  { key: "produccion", label: "Obrador", icon: "flame" },
  { key: "entregas", label: "Entregas", icon: "truck" },
];

/** Which bar item owns a section. */
export const GROUP_OF: Record<Section, string> = Object.fromEntries(
  NAV.flatMap((g) => g.sections.map((s) => [s.key, g.key]))
) as Record<Section, string>;

/**
 * Los nombres viejos de las secciones, para los enlaces que ya existen.
 *
 * La Ayuda enlaza al panel con `?s=<sección>`, y esos enlaces también están en
 * marcadores y en conversaciones. Renombrar sin esto dejaría un enlace guardado
 * abriendo el panel por donde no toca, sin decir por qué.
 */
export const ALIAS_DE_SECCION: Record<string, Section> = {
  contabilidad: "ventas",
  catalogo: "productos",
  textos: "pagina",
  cupones: "promos",
  anuncio: "email",
  correos: "email",
  newsletter: "email",
  suscriptores: "email",
  socios: "promos",
  analytics: "analitica",
  metricas: "analitica",
};

/** What an editor may open: content and catalog, nothing about orders or money. */
export const EDITOR_SECTIONS = new Set<Section>(["productos", "pagina", "promos"]);

/**
 * The bar an actual role gets. An editor only has three sections, so they become
 * the bar itself — grouping three items would be absurd.
 */
export function navFor(editor: boolean) {
  if (!editor) return NAV;
  return [
    { key: "productos", label: "Productos", icon: "store" as IconName, sections: [{ key: "productos" as Section, label: "Productos" }] },
    { key: "pagina", label: "Contenido web", icon: "edit" as IconName, sections: [{ key: "pagina" as Section, label: "Contenido web" }] },
    { key: "promos", label: "Promos", icon: "megaphone" as IconName, sections: [{ key: "promos" as Section, label: "Promos" }] },
  ];
}

// Orientation shown at the top of each section: a one-line "what this is" plus a
// "?" with a fuller explanation. Keeps the panel self-explanatory for the team.
export const SECTION_INFO: Record<Section, { title: string; desc: string; help: string }> = {
  finanzas: {
    title: "Resumen financiero",
    desc: "Ingresos, gastos y resultado del mes según el libro.",
    help: "Los importes dependen de la última actualización del libro. Abre Rentabilidad para el desglose o Banco y efectivo para revisar los saldos.",
  },
  saldos: {
    title: "Banco y efectivo",
    desc: "Estimación de saldos y pedidos por cobrar.",
    help: "Cada saldo parte de su propia referencia. Revisa la fecha de actualización antes de comparar con tu extracto o el efectivo contado.",
  },
  rentabilidad: {
    title: "Rentabilidad",
    desc: "Resultado mensual, margen por producto y punto de equilibrio.",
    help: "Selecciona un mes para comparar el resultado con el anterior. Los cálculos por producto se basan en los costos disponibles.",
  },
  produccion: {
    title: "Obrador",
    desc: "Unidades por preparar, hornear y entregar en la fecha elegida.",
    help: "Consulta lo previsto por día y abre el obrador para preparar y marcar los pedidos listos. Separa las unidades para horno de las congeladas. Usa Entregas para los pedidos listos y en reparto. El calendario de apertura y disponibilidad está en Operaciones.",
  },
  entregas: {
    title: "Entregas y retiros",
    desc: "Pedidos listos para retirar, salir a reparto o confirmar su entrega.",
    help: "Consulta los pedidos listos y en reparto, de todas las fechas. Filtra por fecha o forma de entrega y abre el pedido para ver dirección, contacto y el avance correspondiente. Usa Obrador para preparar pedidos. Los días disponibles de la tienda se configuran en Operaciones › Calendario y apertura.",
  },
  costos: {
    title: "Recetas y costos",
    desc: "Costo por unidad, docena y masa, con ingredientes y envases.",
    help: "Usa tus recetas guardadas y vincula las compras con cada ingrediente. Añade cajas, stickers y otros envases para completar el costo. Las compras de materiales se consultan aquí para calcular precios; no se mezclan con los ingresos de los pedidos.",
  },
  hoy: {
    title: "Hoy",
    desc: "Prioridades pendientes y accesos al trabajo de cada día.",
    help: "Empieza por los pedidos que necesitan coordinación, cobros, mensajes o entregas. Cada acceso abre su lista de trabajo. Obrador muestra las cantidades por preparar. Entregas reúne los pedidos listos y en reparto. El calendario de apertura está en Operaciones.",
  },
  whatsapp: {
    title: "WhatsApp",
    desc: "Conversaciones de NOT, atención compartida y avisos al móvil.",
    help: "Un solo número para todo el equipo. Pulsa Atender antes de responder; los demás verán quién está atendiendo. Vincula la conversación a un pedido y márcala resuelta al terminar. Activa las notificaciones en cada dispositivo. En iPhone abre NOT desde la pantalla de inicio. WhatsApp debe registrarse primero en Twilio y Meta.",
  },
  solicitudes: {
    title: "Consultas web",
    desc: "Consultas que necesitan contacto antes de convertirse en un pedido.",
    help: "Aquí llegan los formularios de la portada. Contacta a la persona, acuerda el pedido y usa Cargar pedido acordado. Marca la solicitud como resuelta cuando esté atendida. Una solicitud no confirma un pago ni entra por sí sola en producción.",
  },
  disponibilidad: {
    title: "Calendario y apertura",
    desc: "Abre o pausa la tienda, organiza los días y las franjas de entrega.",
    help: "Aquí se controla la apertura de la tienda, los días sin producción, los días habituales de reparto y las excepciones. Los precios y el stock están en Productos. Los datos de cobro y los límites generales están en Configuración › Negocio y pagos.",
  },
  pedidos: {
    title: "Pedidos",
    desc: "Busca un pedido, coordina sus datos y consulta su siguiente paso.",
    help: "Abre un pedido para gestionar Entrega, Pago, Editar o Notas. Por coordinar reúne direcciones y fechas pendientes. Usa + Pedido para cargar uno acordado fuera de la web. Producción y entregas tienen su propia área, y los cobros su lista de revisión.",
  },
  clientes: {
    title: "Clientes",
    desc: "Fichas de tus clientes con badges, notas y contacto.",
    help: "Cada ficha muestra cuánto compró, sus badges y su historial. Los badges “Nuevo” y “Frecuente” se asignan solos; el resto los pones tú con un toque. Puedes dejar notas internas, corregir sus datos a mano y escribirle por WhatsApp. WhatsApp y Consultas web están en esta misma área. Las promociones están en Tienda.",
  },
  pagos: {
    title: "Cobros pendientes",
    desc: "Revisa pagos pendientes, saldos por cobrar y devoluciones.",
    help: "Esta cola contiene pagos de pedidos gestionados en la web. Abre el pedido para gestionar diferencias, cancelaciones o reembolsos. Revisa el comprobante y comprueba el ingreso en tu banco antes de confirmar un Zelle: la imagen por sí sola no acredita el pago.",
  },
  ventas: {
    title: "Ventas",
    desc: "Cobros, devoluciones, comisiones y productos vendidos en los pedidos del panel.",
    help: "Consulta los pedidos gestionados en la web y filtra entre compras online y pedidos manuales. Los importes reflejan el historial cargado; amplíalo desde esta pantalla antes de exportar. Las devoluciones se descuentan del pedido original. Las comisiones estimadas se identifican y el resultado no representa el beneficio del negocio ni los depósitos bancarios.",
  },
  gastos: {
    title: "Gastos y facturas",
    desc: "Compras, facturas y pagos pendientes del negocio, con sus comprobantes.",
    help: "Registra un gasto pagado o una factura por pagar. Las compras de ingredientes y envases ya registradas se comparten con Recetas y costos: no las dupliques. El resumen del período incluye ajustes y comisiones; el saldo por pagar reúne todas las facturas abiertas. Registrar un pago aquí no mueve dinero de tu banco.",
  },
  analitica: {
    title: "Analítica web",
    desc: "Visitas medidas, recorrido de compra, canales, campañas y actividad reciente de la tienda.",
    help: "Consulta la evolución y la conversión de las sesiones que aceptan la analítica. Compara canales, crea enlaces para cada campaña y revisa interacciones recientes. Una sesión no equivale a una persona ni a un pedido; los importes, las devoluciones y los pedidos completos se consultan en Ventas y Pedidos. La medición no identifica todos los clics de Facebook o Instagram.",
  },
  productos: {
    title: "Productos",
    desc: "Precios, fotos, stock y disponibilidad de cada producto.",
    help: "Cambia el precio, la foto, el stock o la disponibilidad de cada producto: se aplica al instante en la tienda y en el cobro. Aquí también pones el precio mayorista y el mínimo que puede pedir un cliente. Los ajustes del negocio —Zelle, envío, tope de docenas— ya no están aquí: viven en Configuración › Negocio.",
  },
  email: {
    title: "Correo",
    desc: "Campañas, suscriptores, resultados y correos automáticos en un solo lugar.",
    help: "Prepara campañas en español e inglés, revisa a quién van dirigidas y confirma antes de enviarlas o programarlas. Consulta el progreso y los resultados confirmados, gestiona las bajas y revisa los correos automáticos. Comprar en la tienda no añade a una persona a la lista de novedades.",
  },
  pagina: {
    title: "Contenido web",
    desc: "Los textos y las fotos de la página, en español y en inglés.",
    help: "Todo lo que ve alguien que entra a la web y todavía no compró: las palabras de la portada, las preguntas frecuentes, la tienda y el newsletter en los dos idiomas, y las fotos grandes (portada, historia, proceso y galería). Antes los textos y las fotos estaban en dos sitios distintos editando lo mismo. En gris ves el texto original: si dejas un campo igual que el original, o lo vacías, vuelve el de siempre. Los textos del checkout NO están aquí: van atados al cobro y se cambian por código a propósito.",
  },
  promos: {
    title: "Promociones",
    desc: "Cupones, beneficios y resultados de tus promociones.",
    help: "Gestiona cupones de porcentaje, monto fijo o envío gratis, con mínimo de compra, límite de usos y vencimiento. Consulta las métricas por código y campaña y descarga el detalle en CSV. Las campañas a suscriptores se preparan desde Comunicación, con acceso de administración.",
  },
  negocio: {
    title: "Negocio y pagos",
    desc: "Cobros, entrega, producción y el mensaje de tienda cerrada.",
    help: "Configura a qué Zelle te pagan, los puntos de retiro, el costo de envío, el tope de docenas por día, el plazo para pagar facturas y el mensaje de tienda cerrada. La apertura de la tienda, los días y las franjas de reparto están en Operaciones › Calendario y apertura.",
  },
  equipo: {
    title: "Equipo",
    desc: "Cuentas, invitaciones y permisos de administración, edición, obrador y reparto.",
    help: "Admin gestiona todo. Editor edita contenido y catálogo, sin modificar precios ni acceder a pedidos o pagos. Obrador ve producción y prepara pedidos; Repartidor gestiona entregas. Cliente compra y consulta sus pedidos. Busca el email completo para encontrar una cuenta, aunque le falte el perfil. Al asignar un rol se completa el perfil si es necesario. Usa la invitación sólo si todavía no tiene cuenta. No puedes cambiar tu propio rol.",
  },
  registro: {
    title: "Actividad",
    desc: "Qué se hizo en el panel, quién lo hizo y cuándo.",
    help: "Cada acción importante del panel (marcar un pago, cancelar o reembolsar un pedido, cambiar un precio, borrar un cupón, cambiar un rol) deja una línea aquí con el nombre de quien la hizo. Las marcadas con un triángulo de aviso son las que conviene mirar dos veces, como marcar pagado un pedido sin comprobante. El registro no se puede editar ni borrar: ni tú ni nadie, es a prueba de arrepentimientos.",
  },
};




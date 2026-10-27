import type { IconName } from "@/components/ui/Icon";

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
  | "ventas"
  | "gastos"
  | "analitica"
  | "productos"
  | "disponibilidad"
  | "pagina"
  | "promos"
  | "negocio"
  | "equipo"
  | "correos"
  | "registro";

/** Sections are grouped by the job being done, with stable keys for saved links. */
export const NAV: { key: string; label: string; icon: IconName; sections: { key: Section; label: string }[] }[] = [
  { key: "hoy", label: "Hoy", icon: "clock", sections: [{ key: "hoy", label: "Hoy" }] },
  { key: "pedidos", label: "Pedidos", icon: "box", sections: [
    { key: "pedidos", label: "Pedidos" }, { key: "pagos", label: "Cobros pendientes" },
  ] },
  { key: "produccion", label: "Producción y entregas", icon: "flame", sections: [
    { key: "produccion", label: "Preparar" }, { key: "entregas", label: "Entregar" },
  ] },
  { key: "clientes", label: "Clientes", icon: "chat", sections: [
    { key: "clientes", label: "Clientes" }, { key: "whatsapp", label: "WhatsApp" }, { key: "solicitudes", label: "Consultas web" },
  ] },
  { key: "tienda", label: "Tienda", icon: "store", sections: [
    { key: "productos", label: "Productos" }, { key: "promos", label: "Promociones" },
    { key: "pagina", label: "Contenido web" }, { key: "disponibilidad", label: "Calendario de la tienda" },
  ] },
  { key: "cuentas", label: "Contabilidad", icon: "card", sections: [
    { key: "ventas", label: "Ventas" }, { key: "gastos", label: "Gastos" }, { key: "costos", label: "Recetas y costos" },
  ] },
  { key: "analitica", label: "Analítica web", icon: "globe", sections: [
    { key: "analitica", label: "Analítica web" },
  ] },
  { key: "ajustes", label: "Configuración", icon: "settings", sections: [
    { key: "negocio", label: "Negocio" }, { key: "equipo", label: "Equipo" },
    { key: "correos", label: "Correos automáticos" }, { key: "registro", label: "Actividad" },
  ] },
];

/** Daily actions stay one tap away on a phone; the full menu keeps every destination. */
export const MOBILE_NAV: { key: Section; label: string; icon: IconName }[] = [
  { key: "hoy", label: "Hoy", icon: "clock" },
  { key: "pedidos", label: "Pedidos", icon: "box" },
  { key: "produccion", label: "Preparar", icon: "flame" },
  { key: "pagos", label: "Cobros", icon: "card" },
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
  anuncio: "promos",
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
  produccion: {
    title: "Producción",
    desc: "Unidades por preparar, hornear y entregar en la fecha elegida.",
    help: "Consulta lo previsto por día y abre el obrador para preparar y marcar los pedidos listos. Separa las unidades para horno de las congeladas. Usa Entregar para los pedidos listos y en reparto. El calendario de apertura y disponibilidad está en Tienda.",
  },
  entregas: {
    title: "Entregas y retiros",
    desc: "Pedidos listos para retirar, salir a reparto o confirmar su entrega.",
    help: "Consulta los pedidos listos y en reparto, de todas las fechas. Filtra por fecha o forma de entrega y abre el pedido para ver dirección, contacto y el avance correspondiente. Preparar pedidos está en la otra vista de esta área; los días disponibles de la tienda se configuran en Tienda › Calendario de la tienda.",
  },
  costos: {
    title: "Recetas y costos",
    desc: "Costo por unidad, docena y masa, con ingredientes y envases.",
    help: "Usa tus recetas guardadas y vincula las compras con cada ingrediente. Añade cajas, stickers y otros envases para completar el costo. Las compras de materiales se consultan aquí para calcular precios; no se mezclan con los ingresos de los pedidos.",
  },
  hoy: {
    title: "Hoy",
    desc: "Prioridades pendientes y accesos al trabajo de cada día.",
    help: "Empieza por los pedidos que necesitan coordinación, cobros, mensajes o entregas. Cada acceso abre su lista de trabajo. Preparar contiene las cantidades del obrador; Entregar reúne los pedidos listos y en reparto. El calendario de apertura está en Tienda.",
  },
  whatsapp: {
    title: "WhatsApp",
    desc: "Conversaciones de NOT, atención compartida y avisos al móvil.",
    help: "Un solo número para todo el equipo. Pulsa Atender antes de responder; los demás verán quién está atendiendo. Vincula la conversación a un pedido y márcala resuelta al terminar. Activa las notificaciones en cada dispositivo. En iPhone abre NOT desde la pantalla de inicio. WhatsApp debe registrarse primero en Twilio y Meta.",
  },
  solicitudes: {
    title: "Consultas del formulario",
    desc: "Consultas que necesitan contacto antes de convertirse en un pedido.",
    help: "Aquí llegan los formularios de la portada. Contacta a la persona, acuerda el pedido y usa Cargar pedido acordado. Marca la solicitud como resuelta cuando esté atendida. Una solicitud no confirma un pago ni entra por sí sola en producción.",
  },
  disponibilidad: {
    title: "Calendario de la tienda",
    desc: "Abre o pausa la tienda, organiza los días y las franjas de entrega.",
    help: "Aquí se controla la apertura de la tienda, los días sin producción, los días habituales de reparto y las excepciones. Los precios y el stock están en Productos. Los datos de cobro y los límites generales están en Configuración › Negocio.",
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
    title: "Gastos",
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
  pagina: {
    title: "Contenido web",
    desc: "Los textos y las fotos de la página, en español y en inglés.",
    help: "Todo lo que ve alguien que entra a la web y todavía no compró: las palabras de la portada, las preguntas frecuentes, la tienda y el newsletter en los dos idiomas, y las fotos grandes (portada, historia, proceso y galería). Antes los textos y las fotos estaban en dos sitios distintos editando lo mismo. En gris ves el texto original: si dejas un campo igual que el original, o lo vacías, vuelve el de siempre. Los textos del checkout NO están aquí: van atados al cobro y se cambian por código a propósito.",
  },
  promos: {
    title: "Promos",
    desc: "Cupones de descuento y anuncios a tus suscriptores.",
    help: "Gestiona un cupón (% de descuento, monto fijo o envío gratis, con mínimo de compra, límite de usos y vencimiento) y el anuncio por email a toda la lista de suscriptores. Consulta las métricas por código y campaña y descarga el detalle en CSV.",
  },
  negocio: {
    title: "Negocio",
    desc: "Cobros, entrega, producción y el mensaje de tienda cerrada.",
    help: "Configura a qué Zelle te pagan, los puntos de retiro, el costo de envío, el tope de docenas por día, el plazo para pagar facturas y el mensaje de tienda cerrada. La apertura de la tienda, los días y las franjas de reparto están en Tienda › Calendario de la tienda.",
  },
  correos: {
    title: "Correos automáticos",
    desc: "Los correos que manda la aplicación sola: cuáles son, qué dicen y cuáles quieres que salgan.",
    help: "Cada fila es un correo automático. Dice a quién le llega y qué lo dispara, y con «Ver» se abre exactamente lo que recibe esa persona — no una descripción, el correo. El interruptor lo apaga; debajo de cada uno está escrito qué se pierde al apagarlo, porque varios dejan a un cliente que acaba de pagar sin recibir nada. Abajo del todo, las direcciones que reciben los avisos internos (nuevo pedido, resumen semanal, errores): esa lista NO da acceso al panel, sólo recibe copias.",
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




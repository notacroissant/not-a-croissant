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
  | "costos"
  | "pedidos"
  | "solicitudes"
  | "clientes"
  | "contabilidad"
  | "pagos"
  | "ventas"
  | "gastos"
  | "productos"
  | "disponibilidad"
  | "pagina"
  | "promos"
  | "negocio"
  | "equipo"
  | "correos"
  | "registro";

/** Six work areas. Mobile navigation scrolls without compressing the labels. */
export const NAV: { key: string; label: string; icon: IconName; sections: { key: Section; label: string }[] }[] = [
  { key: "hoy", label: "Hoy", icon: "clock", sections: [{ key: "hoy", label: "Hoy" }] },
  {
    key: "pedidos",
    label: "Pedidos",
    icon: "box",
    sections: [
      { key: "pedidos", label: "Pedidos" },
      { key: "solicitudes", label: "Solicitudes web" },
      { key: "clientes", label: "Clientes" },
    ],
  },
  {
    key: "produccion",
    label: "Producción",
    icon: "flame",
    sections: [{ key: "produccion", label: "Plan de producción" }, { key: "disponibilidad", label: "Calendario y reparto" }],
  },
  {
    key: "tienda",
    label: "Productos y costos",
    icon: "store",
    sections: [
      { key: "productos", label: "Productos" },
      { key: "costos", label: "Recetas, ingredientes y packaging" },
      { key: "pagina", label: "Contenido web" },
      { key: "promos", label: "Promos" },
    ],
  },
  {
    key: "cuentas",
    label: "Finanzas",
    icon: "card",
    sections: [
      { key: "contabilidad", label: "Resumen" },
      { key: "gastos", label: "Movimientos" },
      { key: "pagos", label: "Por cobrar y pagar" },
      { key: "ventas", label: "Informes" },
    ],
  },
  {
    key: "ajustes",
    label: "Configuración",
    icon: "settings",
    sections: [
      { key: "negocio", label: "Negocio" },
      { key: "equipo", label: "Equipo" },
      { key: "correos", label: "Correos automáticos" },
      { key: "registro", label: "Actividad" },
    ],
  },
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
  catalogo: "productos",
  textos: "pagina",
  cupones: "promos",
  anuncio: "promos",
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
    title: "Plan de producción",
    desc: "Unidades por preparar, hornear y entregar en la fecha elegida.",
    help: "Consulta lo previsto por día y abre el obrador para preparar y marcar los pedidos listos. Separa las unidades para horno de las congeladas. El calendario de apertura y reparto está en la pestaña contigua.",
  },
  costos: {
    title: "Recetas, ingredientes y packaging",
    desc: "Costo por unidad, docena y masa, con ingredientes y envases.",
    help: "Usa tus recetas guardadas y vincula las compras con cada ingrediente. Añade cajas, stickers y otros envases para completar el costo. Las facturas de compra se registran en Finanzas; este apartado conserva los mismos datos y referencias.",
  },
  contabilidad: {
    title: "Contabilidad · Resumen",
    desc: "Ingresos, gastos, cuentas y saldos pendientes del negocio.",
    help: "Empieza por la fecha de inicio y los saldos de apertura de tus cuentas. Importar cobros lee los pagos de Stripe, los pedidos cobrados fuera de Stripe y los gastos existentes sin duplicarlos. Los avisos muestran datos que faltan revisar. El resultado usa base de caja: cuenta al cobrar o pagar. Los préstamos, aportes y transferencias se registran aparte de las ventas.",
  },
  hoy: {
    title: "Hoy",
    desc: "Tus tareas pendientes y la producción de hoy, en un vistazo.",
    help: "Empieza por las tareas pendientes: cobros, fechas y solicitudes. Producción muestra los mismos datos que el obrador, en unidades, con horno y congeladas separados. Abre el obrador para preparar y entregar. El calendario y la apertura de la tienda están en Producción › Calendario y reparto.",
  },
  solicitudes: {
    title: "Solicitudes web",
    desc: "Consultas que necesitan contacto antes de convertirse en un pedido.",
    help: "Aquí llegan los formularios de la portada. Contacta a la persona, acuerda el pedido y usa Cargar pedido acordado. Marca la solicitud como resuelta cuando esté atendida. Una solicitud no confirma un pago ni entra por sí sola en producción.",
  },
  disponibilidad: {
    title: "Calendario y reparto",
    desc: "Abre o pausa la tienda, organiza los días y las franjas de entrega.",
    help: "Aquí se controla la apertura de la tienda, los días sin producción, los días habituales de reparto y las excepciones. Los precios y el stock están en Productos. Los datos de cobro y los límites generales están en Configuración › Negocio.",
  },
  pedidos: {
    title: "Pedidos",
    desc: "Todos los pedidos: avanza el estado, confirma fechas y carga los manuales.",
    help: "Cada pedido se avanza con el botón grande (Empezar a hornear → Listo → Entregado). Con “Gestionar” confirmas la fecha, dejas una nota interna, reembolsas o cancelas. Con “+ Pedido manual” cargas los pedidos de Instagram o boca a boca.",
  },
  clientes: {
    title: "Clientes",
    desc: "Fichas de tus clientes con badges, notas y contacto.",
    help: "Cada ficha muestra cuánto compró, sus badges y su historial. Los badges “Nuevo” y “Frecuente” se asignan solos; el resto los pones tú con un toque. Puedes dejar notas internas, corregir sus datos a mano y escribirle por WhatsApp. Está junto a Pedidos porque casi siempre se abre por lo mismo: alguien llamó por su encargo.",
  },
  pagos: {
    title: "Por cobrar y pagar",
    desc: "Pedidos por cobrar, proveedores, vencimientos y pagos parciales.",
    help: "Los pedidos pendientes aparecen solos. Añade las facturas de proveedores y otros cobros; registra los pagos parciales cuando sucedan. Cada pago actualiza el saldo y el libro juntos. En Revisar comprobantes se confirman los Zelle después de comprobarlos en el banco: una captura no demuestra que el dinero llegó.",
  },
  ventas: {
    title: "Informes contables",
    desc: "Resultado, balance, efectivo y libro exportable por período.",
    help: "Consulta ingresos y gastos con las comisiones reales, el balance y el movimiento de efectivo. Abre una cuenta para ver su mayor o exporta el diario en CSV. Puedes cerrar un período después de sincronizar y revisar los avisos; las correcciones quedan en el historial. Los informes reflejan lo registrado y no calculan declaraciones fiscales ni depreciaciones.",
  },
  gastos: {
    title: "Movimientos",
    desc: "Libro de ingresos, gastos, transferencias y conciliación bancaria.",
    help: "Filtra por cuenta, origen, concepto y fechas. Registra gastos, ingresos fuera de la tienda, transferencias, préstamos, aportes y retiros. Adjunta foto o PDF del comprobante. Importa un extracto CSV para conciliar cada fila con su asiento; importar el extracto no vuelve a crear ingresos. Las correcciones agregan una anulación y conservan el original.",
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
    help: "Las dos formas de empujar una venta, juntas porque se piensan juntas: un cupón (% de descuento, monto fijo o envío gratis, con mínimo de compra, límite de usos y vencimiento) y el anuncio por email a toda la lista de suscriptores. Lo normal es crear el cupón y anunciarlo en el mismo rato.",
  },
  negocio: {
    title: "Negocio",
    desc: "Cobros, entrega, producción y el mensaje de tienda cerrada.",
    help: "Configura a qué Zelle te pagan, los puntos de retiro, el costo de envío, el tope de docenas por día, el plazo para pagar facturas y el mensaje de tienda cerrada. La apertura de la tienda, los días y las franjas de reparto están en Producción › Calendario y reparto.",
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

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
  | "pedidos"
  | "clientes"
  | "pagos"
  | "ventas"
  | "gastos"
  | "productos"
  | "pagina"
  | "promos"
  | "negocio"
  | "equipo"
  | "correos"
  | "registro";

/**
 * La barra de abajo: cinco grupos, y dentro de cada uno sus secciones.
 *
 * El panel se lleva con una mano desde un teléfono en el obrador, así que las
 * secciones viven donde ya está el pulgar. El orden es el de un turno: el día
 * de hoy → la cola de pedidos → el dinero → la tienda → lo que se configura una
 * vez.
 *
 * Lo que se arregló al ordenarlo así, porque cada cosa tenía su historia:
 *
 *  - **"Más" no decía nada.** Escondía seis secciones de frecuencias opuestas:
 *    los clientes, que se abren cuando alguien llama, junto al registro de
 *    actividad, que se mira una vez al año. Ahora cada grupo se llama por lo
 *    que guarda.
 *  - **El grupo del dinero se llamaba igual que una de sus hijas.** Estabas en
 *    Pagos y el título de la pantalla decía "Ventas".
 *  - **Catálogo era un cajón**: los productos, el interruptor de la tienda, la
 *    agenda de la semana, los ajustes del negocio y las fotos de la portada,
 *    todo bajo un nombre que promete una sola cosa. Ahora los productos son
 *    Productos, los ajustes son Negocio, la agenda subió a Hoy —se decide sobre
 *    la marcha, no es configuración— y las fotos se fueron con los textos.
 *  - **La página estaba partida en dos**: los textos tenían sección propia y
 *    las fotos vivían dentro de Catálogo, editando las dos lo mismo.
 *
 * Ningún grupo pasa de tres secciones: a 390px, cuatro pastillas en una fila ya
 * van apretadas.
 */
export const NAV: { key: string; label: string; icon: IconName; sections: { key: Section; label: string }[] }[] = [
  { key: "hoy", label: "Hoy", icon: "clock", sections: [{ key: "hoy", label: "Hoy" }] },
  {
    key: "pedidos",
    label: "Pedidos",
    icon: "box",
    sections: [
      { key: "pedidos", label: "Pedidos" },
      { key: "clientes", label: "Clientes" },
    ],
  },
  {
    key: "cuentas",
    label: "Cuentas",
    icon: "card",
    sections: [
      { key: "pagos", label: "Pagos" },
      { key: "ventas", label: "Ventas" },
      { key: "gastos", label: "Gastos" },
    ],
  },
  {
    key: "tienda",
    label: "Tienda",
    icon: "store",
    sections: [
      { key: "productos", label: "Productos" },
      { key: "pagina", label: "Página" },
      { key: "promos", label: "Promos" },
    ],
  },
  {
    key: "ajustes",
    label: "Ajustes",
    icon: "settings",
    sections: [
      { key: "negocio", label: "Negocio" },
      { key: "equipo", label: "Equipo" },
      { key: "correos", label: "Correos" },
      { key: "registro", label: "Registro" },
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
    { key: "pagina", label: "Página", icon: "edit" as IconName, sections: [{ key: "pagina" as Section, label: "Página" }] },
    { key: "promos", label: "Promos", icon: "megaphone" as IconName, sections: [{ key: "promos" as Section, label: "Promos" }] },
  ];
}

// Orientation shown at the top of each section: a one-line "what this is" plus a
// "?" with a fuller explanation. Keeps the panel self-explanatory for the team.
export const SECTION_INFO: Record<Section, { title: string; desc: string; help: string }> = {
  hoy: {
    title: "Hoy",
    desc: "Tu día: qué hornear, qué cobrar, qué coordinar y cómo va la semana.",
    help: "Es el tablero para arrancar la mañana. Los cuadros de arriba te llevan a lo que necesita acción (Zelle por verificar, pedidos por coordinar). Debajo tienes el interruptor de la tienda, la semana con las docenas de cada día —para cerrar los que no puedas—, la lista de horneada y los pedidos de hoy.",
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
    title: "Pagos",
    desc: "Verifica los pagos por Zelle mirando el comprobante.",
    help: "Zelle es una transferencia manual, así que la confirmas tú: aquí ves el comprobante que subió el cliente y, si el dinero llegó, tocas “Marcar como pagado”. Si pagó de más, puedes anotar la diferencia como propina. Los pagos con tarjeta se confirman solos.",
  },
  ventas: {
    title: "Ventas",
    desc: "Cuánto entró, qué se vende más y el detalle por período.",
    help: "Los cuadros muestran los ingresos por período (hoy, 7 y 30 días, total). La analítica te da el ticket promedio, los más vendidos y el desglose por método de pago. En “Depósitos” ves cuánto dinero te está por depositar Stripe en el banco y cuándo. Puedes descargar todo en CSV para tu contabilidad.",
  },
  gastos: {
    title: "Gastos",
    desc: "Carga los gastos para ver tu ganancia neta real.",
    help: "Ingresos menos gastos = ganancia neta. Registra cada gasto con su categoría (y una foto de la factura si quieres). El cuadro “Este mes” te muestra la ganancia neta al instante. También exportas en CSV.",
  },
  productos: {
    title: "Productos",
    desc: "Precios, fotos, stock y disponibilidad de cada producto.",
    help: "Cambia el precio, la foto, el stock o la disponibilidad de cada producto: se aplica al instante en la tienda y en el cobro. Aquí también pones el precio mayorista y el mínimo que puede pedir un cliente. Los ajustes del negocio —Zelle, envío, tope de docenas— ya no están aquí: viven en Ajustes › Negocio.",
  },
  pagina: {
    title: "Página",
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
    help: "Los ajustes que se tocan una vez y se olvidan: a qué Zelle te pagan, tus puntos de retiro, el costo de envío, el tope de docenas por día, los días que tiene un cliente para pagar una factura y el mensaje que se ve con la tienda cerrada. Para cerrar la tienda o un día suelto no vengas aquí: eso se decide sobre la marcha, y está en Hoy.",
  },
  correos: {
    title: "Correos",
    desc: "Los correos que manda la aplicación sola: cuáles son, qué dicen y cuáles quieres que salgan.",
    help: "Cada fila es un correo automático. Dice a quién le llega y qué lo dispara, y con «Ver» se abre exactamente lo que recibe esa persona — no una descripción, el correo. El interruptor lo apaga; debajo de cada uno está escrito qué se pierde al apagarlo, porque varios dejan a un cliente que acaba de pagar sin recibir nada. Abajo del todo, las direcciones que reciben los avisos internos (nuevo pedido, resumen semanal, errores): esa lista NO da acceso al panel, sólo recibe copias.",
  },
  equipo: {
    title: "Equipo",
    desc: "Quién puede entrar al panel y quién reparte.",
    help: "Hay tres roles. Admin: ve y cambia todo (pedidos, pagos, precios, cupones, clientes) — dáselo solo a alguien de máxima confianza. Repartidor: ve los pedidos que tiene que entregar y las direcciones, pero no los pagos ni los precios. Cliente: es una persona común que compra, no ve nada del panel. Para sumar a alguien buscala por email (tiene que haber entrado a la app al menos una vez). Todo cambio de rol queda registrado con tu nombre en el Registro de actividad.",
  },
  registro: {
    title: "Registro de actividad",
    desc: "Qué se hizo en el panel, quién lo hizo y cuándo.",
    help: "Cada acción importante del panel (marcar un pago, cancelar o reembolsar un pedido, cambiar un precio, borrar un cupón, cambiar un rol) deja una línea aquí con el nombre de quien la hizo. Las marcadas con un triángulo de aviso son las que conviene mirar dos veces, como marcar pagado un pedido sin comprobante. El registro no se puede editar ni borrar: ni tú ni nadie, es a prueba de arrepentimientos.",
  },
};


/**
 * El contenido del recorrido de bienvenida y de la página de Ayuda, en un solo
 * sitio para que digan lo mismo: qué puede hacer cada rol en el panel.
 *
 * Los pasos del tour se anclan a las zonas reales por un `anchor`, que se
 * corresponde con un atributo `data-tour="..."` en el panel. Se ancla por
 * atributo y no por selector CSS a propósito: si mañana se reordena la barra,
 * el ancla sigue viajando con su elemento, y un paso cuyo ancla ya no exista se
 * salta solo en vez de apuntar al vacío.
 */

export type GuideRole = "admin" | "editor" | "driver";

export interface TourStep {
  /** data-tour del elemento a resaltar. Ausente = tarjeta centrada, sin foco. */
  anchor?: string;
  title: string;
  body: string;
}

export interface HelpBlock {
  heading: string;
  /** Qué puede hacer, en frases sueltas. */
  can: string[];
  /** Lo que NO puede hacer (cuando importa dejarlo claro). */
  cant?: string[];
}

/** El nombre en español de cada rol, para encabezar la ayuda. */
export const ROLE_TITLE: Record<GuideRole, string> = {
  admin: "Administrador",
  editor: "Editor",
  driver: "Repartidor",
};

export const ROLE_TAGLINE: Record<GuideRole, string> = {
  admin: "Manejas todo el obrador: los pedidos, el dinero y el equipo.",
  editor: "Cuidas cómo se ve la tienda. Los pedidos y el dinero no los tocas.",
  driver: "Ves y avanzas tus entregas del día.",
};

// ── El recorrido de bienvenida (una sola vez) ───────────────────────────────

export const TOUR: Record<GuideRole, TourStep[]> = {
  admin: [
    { title: "Este es tu obrador", body: "Te enseño lo básico en unos toques. Puedes saltártelo y volver a verlo cuando quieras desde Ayuda." },
    { anchor: "hoy", title: "Hoy", body: "Tu resumen del día: qué hornear, qué cobrar y qué coordinar. Es por donde arrancas la mañana." },
    { anchor: "pedidos", title: "Pedidos", body: "Todos los pedidos. Avanzas el estado con el botón grande, confirmas fechas y cargas los de Instagram o boca a boca con “+ Pedido manual”." },
    { anchor: "ventas", title: "Ventas", body: "El dinero: verificas los pagos por Zelle, ves los ingresos, cargas los gastos y creas cupones." },
    { anchor: "mas", title: "Más", body: "Todo lo demás: el catálogo y los precios, los textos de la página, las fichas de clientes, tu equipo, y el registro de quién hizo qué." },
    { title: "Eso es todo", body: "Cuando dudes de algo, en Ayuda tienes esta guía completa. A hornear 🥐" },
  ],
  editor: [
    { title: "Bienvenido al equipo", body: "Esto es lo que puedes hacer. Son tres cosas, así que es rápido." },
    { anchor: "catalogo", title: "Catálogo", body: "Cuidas cómo se ve la tienda: fotos, nombres, stock y disponibilidad de cada producto. Los precios los pone el dueño." },
    { anchor: "textos", title: "Textos", body: "Cambias lo que dice la página —la portada, las preguntas frecuentes, la tienda— en español y en inglés. Guardas y se ve al instante." },
    { anchor: "anuncio", title: "Anuncio", body: "Escribes a los suscriptores cuando hay una novedad que contar." },
    { title: "Y nada más", body: "Los pedidos, los clientes y el dinero no los ves: eso queda con el dueño. Tienes esta guía en Ayuda cuando la necesites." },
  ],
  driver: [
    { title: "Bienvenido", body: "Aquí ves tus entregas. Te lo enseño en dos toques." },
    { anchor: "entregas", title: "Tus entregas del día", body: "Cada tarjeta es una entrega. Tienes la dirección, el teléfono y el pedido." },
    { anchor: "avanzar", title: "Avanza a medida que repartes", body: "Con el botón de cada tarjeta marcas “en camino” y luego “entregado”. El cliente recibe el aviso." },
  ],
};

// ── La página de Ayuda (permanente) ─────────────────────────────────────────

export const HELP: Record<GuideRole, HelpBlock[]> = {
  admin: [
    { heading: "Hoy", can: ["Ves de un vistazo qué hay que hornear, qué Zelle falta verificar y qué pedidos coordinar."] },
    { heading: "Pedidos", can: [
      "Avanzas cada pedido: Empezar a hornear → Listo → Entregado.",
      "Con “Gestionar” confirmas la fecha, dejas una nota interna, reembolsas o cancelas.",
      "Con “+ Pedido manual” cargas los pedidos de Instagram o de boca a boca.",
    ] },
    { heading: "Ventas", can: [
      "Verificas los pagos por Zelle mirando el comprobante.",
      "Ves los ingresos de la semana, cargas los gastos y revisas la ganancia.",
      "Creas y desactivas cupones de descuento.",
    ] },
    { heading: "Catálogo", can: [
      "Cambias precios, fotos, stock y disponibilidad de cada producto.",
      "Configuras los datos de Zelle, el envío, el tope de docenas y el mensaje de tienda cerrada.",
    ] },
    { heading: "Textos", can: [
      "Cambias lo que dice la página —portada, preguntas frecuentes, tienda, pre-order y newsletter— en español y en inglés.",
      "Guardas y se ve al instante, sin esperar a nada.",
      "En gris tienes el texto original: dejar un campo igual que el original, o vaciarlo, borra el cambio y devuelve el de siempre.",
      "Abajo del todo, “Volver a los textos originales” deshace todos los cambios de una vez.",
    ], cant: ["Cambiar los textos del checkout y de los pagos: van atados al cobro y se cambian por código a propósito."] },
    { heading: "Clientes", can: ["Ves la ficha de cada cliente, con su historial, y le dejas notas o insignias."] },
    { heading: "Equipo", can: [
      "Invitas a alguien nuevo y eliges su rol.",
      "Cambias el rol de un miembro o borras su cuenta.",
    ] },
    { heading: "Registro", can: ["Ves quién hizo qué y cuándo: cada pago verificado, cambio de precio o reembolso queda anotado."] },
  ],
  editor: [
    { heading: "Catálogo",
      can: [
        "Cambias las fotos, los nombres y la descripción de los productos.",
        "Ajustas el stock y si un producto se muestra o se oculta.",
        "Subes las fotos de la página (portada, historia, galería).",
      ],
      cant: ["Cambiar precios: eso queda con el dueño."],
    },
    { heading: "Textos",
      can: [
        "Cambias lo que dice la página, en español y en inglés: la portada, las preguntas frecuentes, la tienda, el formulario de pre-order y el newsletter.",
        "Guardas y se ve al instante. En gris tienes siempre el texto original.",
        "Para deshacer, deja el campo igual que el original o vacíalo: el cambio se borra solo.",
      ],
      cant: ["Los textos del checkout y de los pagos: ésos van atados al cobro."],
    },
    { heading: "Anuncio", can: ["Escribes a los suscriptores del newsletter cuando hay una novedad."] },
    { heading: "Lo que no ves", can: [], cant: [
      "Los pedidos y las entregas.",
      "Las fichas de los clientes.",
      "El dinero: cobros, gastos, ingresos.",
    ] },
  ],
  driver: [
    { heading: "Tus entregas", can: [
      "Ves las entregas del día, con la dirección, el teléfono y qué lleva cada una.",
      "Avanzas cada una: “en camino” y luego “entregado”. El cliente recibe el aviso automático.",
    ],
      cant: ["Los pedidos de retiro y el resto del panel no los ves: solo tus entregas."],
    },
  ],
};

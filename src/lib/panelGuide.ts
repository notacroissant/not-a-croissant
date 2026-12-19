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

export type GuideRole = "admin" | "editor" | "driver" | "kitchen";

export interface TourStep {
  /** data-tour del elemento a resaltar. Ausente = tarjeta centrada, sin foco. */
  anchor?: string;
  title: string;
  body: string;
}

/** Los dibujos de la guía. Explican el concepto, no la pantalla: ver Diagrama.tsx. */
export type DiagramName = "pedido" | "roles" | "dinero";

/** Una tarea concreta, contada como la contaría quien la va a hacer. */
export interface HowTo {
  /** El objetivo, en las palabras de quien lo busca ("cobrar un Zelle"). */
  goal: string;
  steps: string[];
  /** El error que se puede cometer aquí, cuando lo hay. Uno, corto. */
  warn?: string;
}

export interface HelpSection {
  /**
   * El id ES la sección del panel (hoy, pedidos, catalogo…), así que sirve de
   * ancla en la Ayuda y de enlace directo: /app/admin?s=<id>. Si algún día no
   * corresponde a ninguna sección (el repartidor no tiene pestañas), se deja
   * `linkable: false` y queda como ancla a secas.
   */
  id: string;
  heading: string;
  /** Una frase que dice para qué existe esta parte. */
  lead: string;
  /** false = no hay sección del panel a la que saltar. */
  linkable?: boolean;
  /** Qué puede hacer, en frases sueltas. */
  can: string[];
  /** Lo que NO puede hacer (cuando importa dejarlo claro). */
  cant?: string[];
  /** El paso a paso de las tareas reales de esta parte. */
  howTo?: HowTo[];
  diagram?: DiagramName;
}

/** Las palabras de la casa. La mitad de las dudas de alguien nuevo son de vocabulario. */
export interface GlossaryEntry {
  term: string;
  def: string;
}

/** El nombre en español de cada rol, para encabezar la ayuda. */
export const ROLE_TITLE: Record<GuideRole, string> = {
  admin: "Administrador",
  editor: "Editor",
  driver: "Repartidor",
  kitchen: "Obrador",
};

export const ROLE_TAGLINE: Record<GuideRole, string> = {
  admin: "Manejas todo el obrador: los pedidos, el dinero y el equipo.",
  editor: "Cuidas cómo se ve la tienda. Los pedidos y el dinero no los tocas.",
  driver: "Ves y avanzas tus entregas del día.",
  kitchen: "Prepara los pedidos y consulta cuántas unidades necesita cada día.",
};

// ── El recorrido de bienvenida (una sola vez) ───────────────────────────────

export const TOUR: Record<GuideRole, TourStep[]> = {
  admin: [
    { title: "Este es tu panel", body: "En el móvil tienes Hoy, Pedidos, Obrador y Entregas. Menú abre las seis áreas y su buscador. En ordenador usa el menú lateral." },
    { anchor: "hoy", title: "Hoy", body: "Empieza por los pedidos y cobros por revisar. También puedes ver cantidades para preparar y entregas, registrar un gasto o cambiar la apertura de la tienda." },
    { anchor: "operaciones", title: "Operaciones", body: "Aquí tienes Pedidos, Cobros pendientes, Obrador, Entregas y el calendario de apertura. Usa + Pedido para crear uno nuevo." },
    { anchor: "cuentas", title: "Finanzas", body: "Consulta el resumen financiero, ventas, gastos, rentabilidad, banco y efectivo o recetas y costos." },
    { anchor: "clientes", title: "Clientes", body: "Abre el directorio, consulta mayoristas y recompra o revisa WhatsApp y consultas web." },
    { anchor: "tienda", title: "Tienda online", body: "Revisa productos, precios, contenido, promociones y analítica de la web." },
    { anchor: "email", title: "Comunicación", body: "Consulta los correos automáticos y el historial, prepara campañas o gestiona los suscriptores." },
    { anchor: "ajustes", title: "Configuración", body: "Revisa los datos del negocio, los pagos, las entregas, la capacidad, las copias, el equipo y la actividad." },
    { title: "Todo a mano", body: "Usa la búsqueda del panel para encontrar un pedido o una tarea. En Ayuda puedes volver a consultar esta guía." },
  ],
  editor: [
    { title: "Bienvenido al equipo", body: "Esto es lo que puedes hacer. Son tres cosas, así que es rápido." },
    { anchor: "productos", title: "Productos", body: "Cuidas cómo se ve la tienda: fotos, nombres, stock y disponibilidad de cada producto. Los precios los pone el dueño." },
    { anchor: "pagina", title: "Contenido web", body: "Cambias lo que dice y lo que se ve en la página —la portada, las preguntas frecuentes, la tienda, las fotos— en español y en inglés. Guardas y se ve al instante." },
    { anchor: "promos", title: "Promos", body: "Las campañas a suscriptores y los cupones los gestiona administración. Aquí puedes consultar dónde se preparan." },
    { title: "Y nada más", body: "Los pedidos, los clientes y el dinero no los ves: eso queda con el dueño. Tienes esta guía en Ayuda cuando la necesites." },
  ],
  kitchen: [
    { title: "Tu pantalla de obrador", body: "Elige el día de entrega. Por atender muestra los pedidos pendientes; Producción conserva todos los totales del día." },
    { title: "Primero lo pendiente", body: "Los números grandes indican las unidades confirmadas que faltan por empezar. El total previsto incluye también las que están en preparación, por revisar, listas y entregadas. Las congeladas se empaquetan sin horno." },
    { title: "Avanzar un pedido", body: "Abre Pedidos y toca Marcar listo cuando esté preparado y empaquetado. Registrar el inicio de preparación es opcional, en Más opciones. Administración confirma fecha y autorización en una sola pantalla." },
  ],
  driver: [
    { title: "Bienvenido", body: "Aquí ves tus entregas. Te lo enseño en dos toques." },
    { anchor: "entregas", title: "Tus entregas del día", body: "Cada tarjeta es una entrega. Tienes la dirección, el teléfono y el pedido." },
    { anchor: "avanzar", title: "Avanza a medida que repartes", body: "Con el botón de cada tarjeta marcas “en camino” y luego “entregado”. El cliente recibe el aviso." },
  ],
};

// ── La página de Ayuda (permanente) ─────────────────────────────────────────

export const HELP: Record<GuideRole, HelpSection[]> = {
  admin: [
    {
      id: "produccion",
      heading: "Plan de producción",
      lead: "Consulta qué preparar y entregar para cada fecha, con horno y congeladas separados.",
      can: ["Eliges la fecha que quieres planificar.", "Abres el obrador con esa misma fecha para preparar y marcar pedidos listos."],
      howTo: [{ goal: "Preparar la próxima jornada", steps: ["Abre Obrador y elige la fecha de entrega.", "Revisa las cantidades previstas y las que ya están confirmadas.", "Abre el obrador para gestionar la preparación y las entregas."] }],
    },
    {
      id: "entregas", heading: "Entregas y retiros",
      lead: "Pedidos ya preparados que esperan retiro, salida a reparto o confirmación de entrega.",
      can: ["Ves pendientes de todas las fechas, incluidos atrasados y sin fecha.", "Filtras por día, forma de entrega o cliente y abres el pedido para gestionarlo."],
      howTo: [{ goal: "Resolver una entrega", steps: ["Abre Operaciones › Entregas y retiros.", "Elige un pedido listo o en reparto y revisa su dirección y forma de entrega.", "Registra el avance correspondiente desde el pedido cuando ocurra."] }],
    },
    {
      id: "costos",
      heading: "Recetas, ingredientes y packaging",
      lead: "En Ventas y costos calculas la masa, las unidades y las docenas con sus envases.",
      can: ["Editas las recetas existentes sin tener que volver a introducirlas.", "Vinculas ingredientes con las compras registradas y añades cajas y stickers."],
      howTo: [{ goal: "Completar el costo de una docena", steps: ["Abre Ventas y costos › Recetas y costos.", "Revisa el rendimiento de la receta y los ingredientes vinculados.", "Añade el envase y su cantidad para consultar el costo completo de materiales."] }],
    },
    {
      id: "hoy",
      heading: "Hoy",
      lead: "El tablero con el que se arranca la mañana: qué hornear, qué cobrar, qué coordinar y qué solicitudes atender.",
      can: [
        "Abre Obrador para consultar cualquier fecha o Mañana para ir al obrador del día siguiente.",
        "Cobros resume hoy, el mes y lo pendiente. Si la vista es parcial, abre Ventas y amplía el historial. La comparación de siete días requiere el historial completo y pagos con fecha.",
        "Los cuadros de arriba te llevan a coordinación, cobros, WhatsApp y consultas web.",
        "Tienes un acceso al calendario y a la apertura de la tienda.",
        "Obrador y Entregas abren sus propias listas, sin mezclar sus formularios en Hoy.",
      ],
      howTo: [
        {
          goal: "Empezar el día sin que se me escape nada",
          steps: [
            "Abre Hoy y mira los cuadros de arriba: si alguno tiene número, hay algo esperándote.",
            "Toca el cuadro para abrir su lista: direcciones y fechas pendientes, cobros por revisar o consultas.",
            "Abre Obrador para consultar las cantidades del obrador y Entregas para los pedidos listos o en reparto.",
          ],
        },
      ],
    },
    {
      id: "disponibilidad",
      heading: "Calendario y apertura",
      lead: "En Tienda organizas la apertura, los días de producción y las franjas de reparto.",
      can: ["Abres o cierras la tienda.", "Cierras días de producción y consultas el cupo comprometido.", "Configuras los días habituales de reparto y las fechas excepcionales."],
      howTo: [
        {
          goal: "Cerrar un día que no horneas",
          steps: [
            "En Operaciones › Calendario y apertura, busca «Los próximos días».",
            "Toca el día: queda tachado y en gris.",
            "Desde ese momento la web deja de tomar pedidos para ese día.",
            "Para volver a abrirlo, tócalo otra vez.",
          ],
          warn: "Cerrar un día NO cancela los pedidos que ya tuviera: a ésos hay que llamarlos. Y para cerrar varios días seguidos (vacaciones), ciérralos uno a uno o apaga la tienda entera con el interruptor de arriba.",
        },
        {
          goal: "Saber cuánto tienes comprometido cada día",
          steps: [
            "Pon el tope de docenas por día en Configuración › Negocio.",
            "En «Los próximos días» verás en cada uno cuántas docenas llevas de ese tope.",
            "Un día en granate está lleno: la web ya no toma más pedidos para ese día.",
            "«Queda poco» avisa cuando faltan tres docenas o menos.",
          ],
        },
        {
          goal: "Cerrar la tienda unos días",
          steps: [
            "En Operaciones › Calendario y apertura, usa el interruptor de Tienda abierta / cerrada.",
            "Antes de cerrarla, escribe el mensaje que quieres que vea la gente en Configuración › Negocio.",
            "Con la tienda cerrada nadie puede hacer un pedido nuevo. Los que ya están siguen su curso normal.",
          ],
        },
      ],
    },
    {
      id: "solicitudes",
      heading: "Solicitudes web",
      lead: "Formularios de la portada que necesitan una respuesta antes de convertirse en pedidos.",
      can: ["Ves quién espera respuesta y sus datos de contacto.", "Marcas una solicitud como contactada o resuelta.", "Cargas el pedido una vez acordados los productos y la entrega."],
      howTo: [{ goal: "Atender una solicitud de la web", steps: ["Abre Clientes › Consultas web y revisa la consulta.", "Contacta a la persona y acuerda lo necesario.", "Usa Cargar pedido acordado y después marca la solicitud como resuelta."] }],
    },
    {
      id: "pedidos",
      heading: "Pedidos",
      lead: "Los más recientes aparecen primero. Abre una ficha para gestionar todo sin perder la pantalla de origen.",
      diagram: "pedido",
      can: [
        "Los pedidos se ordenan por entrada, del más nuevo al más antiguo. Puedes elegir Primero en entrar o Fecha de entrega. La marca Nuevo se retira al abrirlo en este dispositivo.",
        "Avanzas cada pedido con el botón grande: Empezar a hornear → Marcar como listo → Salió a reparto o Marcar retirado → Marcar entregado.",
        "Abres el mismo pedido desde Hoy, Cobros, Ventas, Producción, Clientes o la búsqueda. En Editar pedido cambias cantidades, descuento y entrega.",
        "Pasar un pedido a domicilio le suma el envío; pasarlo a retiro se lo quita y borra la dirección. Si ya estaba pagado, la diferencia queda anotada o se le devuelve.",
        "Un pedido puede ir a precios mayoristas: se marca al cargarlo y el pedido queda etiquetado como tal.",
        "A un mayorista el envío se lo pones tú, porque depende de dónde esté. Al resto se les cobra la tarifa de la casa.",
        "Le mandas la factura al cliente desde la pestaña Pago. La manda Stripe, y cuando la pagan el pedido se marca pagado solo.",
        "En Pedido y entrega confirmas la fecha; en Notas dejas recordatorios; en Pago están las facturas y comprobantes. Cancelar pedido y Reembolsar están visibles arriba de la ficha.",
        "Con “+ Pedido”, disponible desde cualquier sección, cargas los que llegan por fuera de la app. Si te pagaron por Zelle, ahí mismo le adjuntas la captura.",
        "A un cliente que ya pidió antes no hace falta volver a escribirlo: escribe dos letras de su nombre, su teléfono o su email y elígelo de la lista. Trae su contacto, su dirección y su lista de precios.",
        "Cada vez que avanzas un pedido, el cliente recibe el aviso solo. No hace falta escribirle.",
        "Si conectaste el calendario, cada entrega a domicilio aparece ahí con la dirección y el teléfono. Mover la fecha mueve el evento; cancelar el pedido lo borra.",
      ],
      howTo: [
        {
          goal: "Avanzar un pedido",
          steps: [
            "Busca el pedido en la lista (arriba tienes el buscador por número, nombre o teléfono).",
            "Abre la ficha y toca el botón de preparación o entrega. Indica el siguiente paso.",
            "Ya está: el estado cambia y al cliente le llega el aviso.",
          ],
          warn: "El botón avanza, no retrocede. Si te pasas de estado, abre Pedido y entrega → Corregir estado manualmente.",
        },
        {
          goal: "Guardar el comprobante de un Zelle",
          steps: [
            "Si lo cargas tú: en “+ Pedido manual”, elige Zelle como método y toca “Adjuntar comprobante del Zelle”.",
            "Si la captura te llega después: abre el pedido desde donde estés y entra en Pago → Adjuntar comprobante.",
            "Si adjuntaste la que no era, tócalo otra vez para cambiarla, o “Quitar”.",
          ],
          warn: "Al adjuntarlo tú o el cliente, la aplicación lee el importe y lo compara con el pedido. Una diferencia clara se registra automáticamente como propina; puedes corregirla con “No era propina”. Si la imagen es ambigua o no se puede leer, queda pendiente de revisión. Comprueba el ingreso en tu cuenta antes de marcar el pago como recibido.",
        },
        {
          goal: "Cargar un pedido de alguien que ya pidió antes",
          steps: [
            "Toca “+ Pedido manual”.",
            "Escribe dos letras de su nombre, o los primeros números de su teléfono, o parte de su email.",
            "Sale “¿Cliente existente?” con su nombre y, debajo, la dirección a la que le llevaste la última vez.",
            "Tócalo: se rellenan solos el nombre, el teléfono, el email, la dirección entera y su lista de precios.",
            "Carga las medialunas y crea el pedido.",
          ],
          warn: "La dirección es la de la última vez que pidió a domicilio. Si se mudó, cámbiala a mano — y a partir de ese pedido, la nueva es la que se rellenará.",
        },
        {
          goal: "Confirmar la fecha de un pedido",
          steps: [
            "La fecha que eligió el cliente es una preferencia, no un compromiso: sale como tentativa.",
            "Abre “Gestionar” en el pedido y elige la fecha y la franja acordadas.",
            "Al guardarla, el cliente recibe la confirmación con la fecha de verdad.",
          ],
        },
        {
          goal: "Cargar un pedido que llegó por fuera de la app",
          steps: [
            "Toca “+ Pedido manual” (está también en el botón flotante, desde cualquier pestaña).",
            "Escribe el nombre; si el cliente ya compró antes, te lo sugiere y se rellena solo.",
            "Elige los productos con + y −, el retiro o la entrega, y la fecha.",
            "Si ya te pagó, marca “pagado” y con qué método.",
          ],
          warn: "Aquí puedes cargar cualquier cantidad, también por debajo del mínimo de un producto: el mínimo es una regla para el cliente, no para ti.",
        },
        {
          goal: "Cobrarle a un mayorista (un café, un negocio)",
          steps: [
            "Una sola vez, en Tienda online › Productos y precios: a cada producto ponle su “Precio mayorista”. Es una segunda lista, no un descuento — no sale en la tienda.",
            "Carga el pedido con “+ Pedido manual” y toca “Poner mayorista” arriba de los productos: los precios cambian a la lista mayorista delante de ti.",
            "La próxima vez que elijas a ese mismo cliente de la lista de sugerencias, el pedido arranca mayorista solo. La marca se pone una vez.",
            "Para cobrarlo, abre “Gestionar” y toca “Enviar factura”. La manda Stripe.",
          ],
          warn: "Un producto sin precio mayorista se le cobra al precio de siempre — no se le hace descuento por su cuenta. Si falta alguno, el formulario te lo dice por su nombre antes de guardar.",
        },
        {
          goal: "Mandarle la factura a un cliente (Stripe)",
          steps: [
            "El pedido tiene que tener el email del cliente: la factura se manda ahí.",
            "Abre “Gestionar” en el pedido y toca “Enviar factura por $…”. Te dice el importe antes de mandarla.",
            "La factura la crea y la manda STRIPE, con tu marca y con los métodos de pago que tengas puestos en tu cuenta de Stripe. Si ese cliente ya existe en tu Stripe, usa el mismo — no te crea uno repetido.",
            "Al pie de la factura le va la fecha de entrega, y si es a domicilio también la dirección: así el cliente sabe qué entrega está pagando.",
            "En la tarjeta del pedido te queda el estado (“Factura enviada, sin pagar”) y un enlace para verla.",
            "Cuando el cliente la paga, el pedido se marca pagado solo. No hay que entrar a Stripe a mirar.",
          ],
          warn: "El plazo de pago se pone una vez en Configuración › Negocio. Confirma la fecha del pedido ANTES de mandar la factura: si no, el pie dice “a coordinar”. Tocar el botón dos veces no manda dos facturas: te devuelve la que ya está.",
        },
        {
          goal: "Cambiar un pedido que ya existe (agregar, quitar o descontar)",
          steps: [
            "Toca el pedido en la lista — la parte de arriba de la tarjeta, donde está el número y el nombre.",
            "Cambia las cantidades con + y −, o pon a cero lo que el cliente ya no quiere.",
            "Si vas a hacer un descuento, elige dólares o porcentaje y escribe el motivo. El motivo es obligatorio y queda en el Registro.",
            "Antes de guardar, lee la frase de abajo: te dice exactamente qué va a pasar con el dinero.",
          ],
          warn: "Si el total BAJA y el pedido estaba pagado con tarjeta, la diferencia se devuelve sola. Si SUBE, la app no le cobra nada a nadie: queda anotada una “diferencia por cobrar” y la cobras tú.",
        },
        {
          goal: "Cancelar o devolver el dinero de un pedido",
          steps: [
            "Abre el pedido y pulsa Reembolsar, arriba en la ficha.",
            "Cancelar deja el pedido anulado y avisa al cliente.",
            "Si el pago fue con tarjeta, el reembolso se manda solo a Stripe. Si fue Zelle o efectivo, el dinero lo devuelves tú por fuera: la app sólo lo anota.",
          ],
          warn: "Las dos cosas quedan con tu nombre en el Registro. Es a propósito.",
        },
      ],
    },
    {
      id: "clientes",
      heading: "Clientes",
      lead: "La ficha de cada persona que te compró, con su historia.",
      can: [
        "Ves cuánto compró y su historial cargado. Toca cualquier pedido para gestionarlo sin salir de la ficha del cliente.",
        "Le pones badges. “Nuevo” y “Frecuente” se ponen solos; el resto los eliges tú.",
        "Dejas notas internas que el cliente no ve.",
        "Le escribes por WhatsApp desde su ficha.",
      ],
    },
    {
      id: "pagos",
      heading: "Cobros pendientes",
      lead: "Pagos pendientes, saldos tras una edición, facturas y devoluciones que necesitan revisión.",
      diagram: "dinero",
      can: [
        "Ves el comprobante que subió el cliente y, si el dinero llegó, marcas el pedido como pagado.",
        "Filtras por tipo de revisión y abres el pedido para consultar sus datos y comprobantes.",
      ],
      howTo: [
        {
          goal: "Cobrar un pago por Zelle",
          steps: [
            "Entra en Operaciones › Cobros pendientes y abre el pedido que quieras revisar.",
            "Abre el comprobante y compruébalo contra tu cuenta de Zelle de verdad.",
            "Comprueba remitente, importe y fecha en tu banco, y toca “Confirmar ingreso en el banco”. El cliente recibe la confirmación.",
          ],
          warn: "Una captura puede ser falsa aunque el importe coincida. Los avisos ayudan a revisar imágenes repetidas y transferencias pendientes; sólo tu banco confirma el ingreso.",
        },
        {
          goal: "El comprobante no dice si se revisó",
          steps: [
            "Debajo del comprobante verás “Este comprobante no se ha leído”.",
            "Toca “Revisar el comprobante”: lo lee y te dice si el monto cuadra con el pedido.",
            "Si sigue sin leerse, es que la lectura automática no está activada todavía. No pasa nada: el comprobante está guardado igual y lo compruebas tú.",
          ],
          warn: "La lectura corre sola al adjuntar la captura. Este botón es para las que se guardaron antes de que existiera, o mientras la lectura estaba apagada.",
        },
        {
          goal: "Alguien pagó de más y quiere dejar propina",
          steps: [
            "La lectura muestra el importe del recibo y el sobrante respecto al pedido.",
            "Una diferencia clara se anota automáticamente como propina. Los recibos con avisos o importes dudosos requieren revisión.",
            "Si no era propina, toca “No era propina” y aclara la diferencia con el cliente. Confirma el ingreso en el banco antes de marcar el pedido pagado.",
          ],
          warn: "La propina se guarda aparte del total del pedido —el pedido sigue costando lo que cuesta, así que editarlo o reembolsarlo no la toca— pero en las cuentas suma como una venta más. Y anotarla NO marca el pedido como pagado; eso lo sigues decidiendo tú.",
        },
      ],
    },
    {
      id: "finanzas", heading: "Resumen financiero",
      can: ["Abre el detalle de cada área financiera desde el mismo resumen."],
      lead: "Consulta ingresos, gastos y resultado del mes. Los datos se leen del libro y el resultado queda pendiente si la información está incompleta.",
    },
    {
      id: "saldos", heading: "Banco y efectivo",
      can: ["Comprueba la fecha de referencia del banco y el último recuento de efectivo."],
      lead: "Revisa cada referencia y la fecha de actualización. Los cobros pendientes figuran aparte de los saldos.",
    },
    {
      id: "rentabilidad", heading: "Rentabilidad",
      can: ["Elige un mes y consulta el desglose para entender los cambios."],
      lead: "Compara el resultado mensual y los márgenes por producto. Revisa las advertencias antes de interpretar datos parciales.",
    },
    {
      id: "gastos", heading: "Gastos y facturas",
      lead: "Registra compras, guarda sus comprobantes y revisa las facturas pendientes de pago.",
      can: ["Usa Registrar gasto desde Hoy o entra en Finanzas para revisar el historial."],
    },
    {
      id: "ventas", heading: "Ventas de la tienda",
      lead: "Ventas muestra cobros y devoluciones de pedidos. En Rentabilidad puedes comparar el resultado del libro con el mes anterior y simular márgenes sin modificar tus cuentas.",
      can: ["Filtras entre compras online, pedidos manuales o todos los pedidos del panel.", "Consultas productos vendidos, métodos de pago y comisiones reales o estimadas.", "Cargas más historial antes de exportar los pedidos en CSV."],
      howTo: [{ goal: "Revisar las ventas", steps: ["Abre Ventas y comprueba si el historial está completo.", "Elige el origen y el período; las devoluciones se descuentan del pedido original.", "Descarga el CSV de los pedidos cargados cuando necesites el detalle."] }],
    },
    {
      id: "productos",
      heading: "Productos",
      lead: "Lo que vendes y a cuánto. Cada cambio se aplica al instante en la tienda y en el cobro.",
      can: [
        "Cambias el precio, la foto, el nombre, el stock y la disponibilidad de cada producto.",
        "Cada producto lleva además un precio mayorista: la segunda lista, la que pagan los cafés y negocios. No sale en la tienda.",
        "Le pones un mínimo: la cantidad más chica que puede pedir un cliente.",
      ],
      cant: [
        "Los ajustes del negocio (Zelle, envío, tope de docenas) ya no están aquí: están en Configuración › Negocio.",
        "La apertura, los días y el reparto están en Operaciones › Calendario y apertura.",
      ],
      howTo: [
        {
          goal: "Poner la lista de precios mayorista",
          steps: [
            "Entra en Productos y abre el producto.",
            "Baja hasta “Precio mayorista” y escribe lo que le cobras a un negocio. Debajo te enseña cómo le queda.",
            "Repítelo en cada producto que vendas al por mayor. El que dejes vacío se le cobrará al precio de siempre.",
            "Ese precio no aparece en la tienda: sólo se usa cuando marcas un pedido manual como mayorista.",
          ],
          warn: "La ½ docena mayorista no se pone aparte: sale a la mitad de la docena mayorista.",
        },
        {
          goal: "Cambiar un precio",
          steps: [
            "Entra en Productos y abre el producto.",
            "Escribe el precio nuevo y guarda.",
            "Ya está en la tienda y en el cobro. Los pedidos que ya existen mantienen el precio con el que se hicieron.",
          ],
        },
        {
          goal: "Poner un mínimo a un producto",
          steps: [
            "Abre el producto y busca el campo “Mínimo”.",
            "Es la cantidad más chica que un CLIENTE puede pedir. Sirve para lo que no rinde hacer de a uno.",
            "Debajo del campo, en gris, te dice lo que la tienda hace HOY con ese producto. Léelo antes de guardar: cambia al escribir.",
            "Desde “Pedido manual” tú sigues cargando lo que quieras: el mínimo no te aplica.",
          ],
        },
        {
          goal: "Que se pueda pedir media docena sola",
          steps: [
            "Abre el producto en Tienda online › Productos y precios y comprueba que tenga precio de ½ docena. Sin ese precio, la tienda ni ofrece la media.",
            "En “Mínimo (doc)” escribe ½ y guarda.",
            "La frase gris de debajo tiene que decir “La media docena se vende sola”.",
          ],
          warn: "Con el Mínimo VACÍO la tienda deja elegir ½, pero exige que el pedido sume una docena entre productos — así que media docena sola se le rechaza al cliente. Vacío y ½ no son lo mismo.",
        },
      ],
    },
    {
      id: "pagina",
      heading: "Contenido web",
      lead: "Los textos y las fotos de la página, en español y en inglés, sin esperar a nadie.",
      can: [
        "Editas la portada, las preguntas frecuentes, la tienda, el formulario de pre-order y el newsletter.",
        "Subes las fotos grandes: portada, historia, proceso y galería.",
        "Guardas y se ve al instante.",
        "En gris tienes siempre el texto original, para comparar.",
        "El buscador encuentra un texto por lo que dice, en cualquiera de los dos idiomas.",
      ],
      cant: ["Los textos del checkout y de los pagos: van atados al cobro y se cambian por código a propósito."],
      howTo: [
        {
          goal: "Cambiar una frase de la página",
          steps: [
            "Entra en Contenido web, elige Textos e idiomas y busca la frase escribiendo un trozo de ella.",
            "Escribe la versión nueva en Español, y en English si también la quieres cambiar ahí.",
            "Toca “Guardar”. Con “Ver la página ↗” lo compruebas en el momento.",
          ],
          warn: "Si el texto tiene algo entre llaves —{n}, {name}— eso lo rellena la página con el dato real. Tiene que seguir estando, o no te deja guardar.",
        },
        {
          goal: "Cambiar la foto de la portada",
          steps: [
            "Entra en Contenido web y elige Fotos y galería.",
            "Elige la foto nueva desde el teléfono. Se sube y se aplica sola.",
            "Baja a la galería si quieres cambiar también las de abajo.",
          ],
        },
        {
          goal: "Volver atrás un texto",
          steps: [
            "Toca “↺ original” en ese campo, o vacíalo del todo.",
            "Guarda. El cambio se borra y vuelve el texto de siempre.",
            "Para deshacerlo TODO de una vez, abajo del todo está “Volver a los textos originales”.",
          ],
        },
      ],
    },
    {
      id: "promos",
      heading: "Promos",
      lead: "Cupones, beneficios y resultados de las promociones de la tienda.",
      can: [
        "Creas un cupón de % de descuento, de monto fijo en $ o de envío gratis.",
        "Le pones mínimo de compra, límite de usos y fecha de vencimiento.",
        "Lo pausas, lo reactivas o lo borras cuando quieras.",
        "Abres Email para preparar una campaña a suscriptores con su revisión independiente.",
      ],
      howTo: [
        {
          goal: "Crear un código de descuento",
          steps: [
            "Entra en Promos y crea un cupón nuevo.",
            "Elige el tipo: porcentaje, monto fijo o envío gratis.",
            "Ponle un límite de usos y un vencimiento. Un cupón sin límite es un cupón que va a seguir vivo el año que viene.",
          ],
        },
        {
          goal: "Avisar de una horneada nueva",
          steps: [
            "Abre Email y crea una campaña con su asunto y mensaje en cada idioma.",
            "Guarda el borrador, revisa los destinatarios y confirma cuándo enviarlo.",
          ],
          warn: "Esto no se puede deshacer: un email enviado está enviado. Léelo dos veces antes de confirmar.",
        },
      ],
    },
    {
      id: "negocio",
      heading: "Negocio",
      lead: "Los ajustes que se tocan una vez y se olvidan: cobros, entrega, producción y el mensaje de cerrado.",
      can: [
        "Pones a qué Zelle te pagan y a nombre de quién: es lo que ve el cliente al pagar.",
        "Escribes tus puntos de retiro, uno por línea.",
        "Fijas el costo de envío y el recargo por tarjeta.",
        "En Operaciones › Calendario y apertura eliges los días habituales y habilitas o cierras fechas excepcionales. Guarda el calendario para aplicarlo a la tienda.",
        "Una excepción de un solo pedido se acuerda desde su gestión sin abrir esa fecha a otros clientes.",
        "Pones el tope de docenas por día, que es lo que llena los días en la agenda de Operaciones › Calendario y apertura.",
        "Eliges cuántos días tiene un cliente para pagar una factura de Stripe.",
        "Escribes el mensaje que se ve cuando cierras la tienda.",
      ],
      howTo: [
        {
          goal: "Cambiar el costo de envío",
          steps: [
            "Entra en Configuración › Negocio y busca «Entrega».",
            "Escribe el costo nuevo. Un 0 significa envío gratis.",
            "Se aplica a los pedidos nuevos; los que ya existen mantienen el que se les cobró.",
          ],
          warn: "A un cliente mayorista el envío se lo escribes tú en cada pedido, porque depende de dónde esté. Esta tarifa es para el resto.",
        },
        {
          goal: "Poner el tope de docenas que puedo hornear",
          steps: [
            "En «Producción», escribe cuántas docenas aceptas por día. Un 0 es sin límite.",
            "Ve a Operaciones › Calendario y apertura: en «Los próximos días» cada día enseña cuánto llevas de ese tope.",
            "Cuando un día se llena, la web deja de tomar pedidos para esa fecha sola.",
          ],
        },
      ],
    },
    {
      id: "equipo",
      heading: "Equipo",
      lead: "Quién entra al panel y qué ve cada uno.",
      diagram: "roles",
      can: [
        "Invitas por email a alguien que todavía no tiene cuenta, eligiendo su rol y el idioma del correo.",
        "Cambias el rol de alguien del equipo.",
        "Borras una cuenta.",
      ],
      howTo: [
        {
          goal: "Sumar a alguien al equipo",
          steps: [
            "Entra en Equipo y escribe su email en “Invitar por email”.",
            "Elige el rol y el idioma en que le va a llegar el correo (ES / EN).",
            "Le llega un enlace: lo toca, elige una contraseña y ya está dentro con ese rol.",
          ],
          warn: "El enlace sirve UNA vez y vence a los 7 días. Si ya tiene cuenta, busca el email completo y asigna el rol. Si le falta el perfil, se completa al guardar.",
        },
        {
          goal: "Elegir qué rol darle",
          steps: [
            "Administrador: ve y cambia todo, incluido el dinero. Sólo para alguien de máxima confianza.",
            "Editor: edita contenido y catálogo. No puede modificar precios ni acceder a pedidos, clientes o pagos.",
            "Repartidor: ve sólo las entregas que tiene que hacer, con dirección y teléfono. No ve pagos ni precios.",
            "Obrador: consulta las cantidades del día y avanza la preparación. Los permisos de cobro y configuración quedan con administración.",
          ],
        },
      ],
    },
    {
      id: "email", heading: "Email y suscriptores",
      lead: "Campañas, lista de suscriptores, resultados y avisos automáticos en un solo lugar.",
      can: ["Guardas campañas en español e inglés y revisas sus destinatarios antes de enviar o programar.", "Pausas o cancelas los siguientes lotes y revisas aceptados, entregas confirmadas e incidencias.", "Consultas las altas, el idioma y las bajas; comprar no incorpora a nadie al newsletter.", "En Automáticos revisas las plantillas, los interruptores y el historial de correos.", "Ajustas los destinatarios de avisos internos; recibir correos no da acceso al panel."],
      howTo: [
        { goal: "Preparar una campaña", steps: ["Abre Comunicación › Campañas › Nueva campaña y escribe cada idioma que vaya a enviarse.", "Guarda el borrador y revisa su vista previa.", "Revisa la audiencia y confirma el envío o su programación en hora de Nueva York."] },
        { goal: "Revisar los avisos de pedidos", steps: ["Abre Comunicación › Automáticos e historial.", "Busca el correo, abre su vista previa y revisa los destinatarios antes de guardar."] },
      ],
    },
    {
      id: "registro",
      heading: "Actividad",
      lead: "Qué se hizo en el panel, quién lo hizo y cuándo. No se puede editar ni borrar.",
      can: [
        "Cada acción importante deja una línea con el nombre de quien la hizo.",
        "Las marcadas con un triángulo de aviso son las que conviene mirar dos veces — por ejemplo, un Zelle marcado pagado sin comprobante.",
        "Filtras para ver sólo las señaladas.",
      ],
      cant: ["Editarlo o borrarlo: ni tú ni nadie. Es a prueba de arrepentimientos, y por eso sirve."],
    },
  ],

  editor: [
    {
      id: "productos",
      heading: "Productos",
      lead: "Cómo se ve la tienda: las fotos, los nombres y qué está disponible.",
      can: [
        "Cambias las fotos, los nombres y la descripción de los productos.",
        "Ajustas el stock y si un producto se muestra o se oculta.",
      ],
      cant: ["Cambiar precios: eso queda con el dueño."],
      howTo: [
        {
          goal: "Cambiar la foto de un producto",
          steps: [
            "Entra en Productos y abre el producto.",
            "Sube la foto nueva. Se aplica al instante en la tienda.",
          ],
          warn: "Usa una foto apaisada y bien iluminada: se ve en pantallas muy distintas, y una foto oscura hace que el producto parezca otro.",
        },
      ],
    },
    {
      id: "pagina",
      heading: "Contenido web",
      lead: "Las palabras y las fotos de la página, en español y en inglés.",
      can: [
        "Editas la portada, las preguntas frecuentes, la tienda, el pre-order y el newsletter.",
        "Subes las fotos grandes: portada, historia, proceso y galería.",
        "Guardas y se ve al instante. En gris tienes siempre el original.",
        "El buscador encuentra una frase por lo que dice, en cualquiera de los dos idiomas.",
      ],
      cant: ["Los textos del checkout y de los pagos: ésos van atados al cobro."],
      howTo: [
        {
          goal: "Cambiar una frase",
          steps: [
            "Busca la frase escribiendo un trozo de ella.",
            "Escribe la versión nueva y guarda.",
            "Con “Ver la página ↗” lo compruebas en el momento.",
          ],
          warn: "Lo que está entre llaves —{n}, {name}— lo rellena la página con el dato real. Tiene que seguir ahí.",
        },
        {
          goal: "Deshacer",
          steps: [
            "Toca “↺ original” en el campo, o vacíalo.",
            "Guarda. Vuelve el texto de siempre.",
          ],
        },
      ],
    },
    {
      id: "promos",
      heading: "Promos",
      lead: "Las promociones y campañas se coordinan con administración.",
      can: ["Consultas dónde prepara administración las campañas de email."],
      cant: ["Los cupones cambian precios y los envíos afectan a la lista de suscriptores; ambos quedan con administración."],
    },
    {
      id: "limites",
      heading: "Lo que no ves",
      lead: "Tu rol está hecho para que puedas trabajar sin cargar con lo demás.",
      linkable: false,
      diagram: "roles",
      can: [],
      cant: [
        "Los pedidos y las entregas.",
        "Las fichas de los clientes.",
        "El dinero: cobros, gastos, ingresos.",
        "Los precios.",
      ],
    },
  ],

  kitchen: [
    {
      id: "produccion", heading: "Producción diaria", linkable: false,
      lead: "Las cantidades de horno y congeladas para la fecha de entrega seleccionada.",
      can: ["Ves lo que falta empezar, lo que está en preparación y lo listo.", "El total del día conserva lo entregado. Las rellenas ya están incluidas en el horno.", "Cambias entre Hoy, Mañana y otras fechas."],
      howTo: [{ goal: "Saber cuántas unidades preparar", steps: ["Elige la fecha en el obrador.", "Lee el total previsto y el desglose de productos. Por revisar muestra lo pendiente de confirmación; Por preparar muestra las unidades confirmadas que ya puedes empezar."] }],
    },
    {
      id: "pedidos", heading: "Preparar pedidos", linkable: false,
      lead: "Cada pedido indica cantidades, forma de entrega y estado de preparación.",
      can: ["Usas filtros y búsqueda por número, cliente o producto.", "Marcas listo directamente al terminar o seleccionas varios pedidos preparados en una tanda.", "Por atender muestra lo pendiente. Entregados tiene su propio filtro y conserva las cantidades del día.", "Corriges tu último avance durante un minuto con Deshacer."],
      cant: ["Cambiar fechas, autorizar pedidos sin pago o editar la configuración: lo hace administración."],
    },
    {
      id: "pantalla", heading: "Opciones de la tablet", linkable: false,
      lead: "Los controles de sonido, pantalla e impresión están reunidos en Opciones.",
      can: ["Activas el sonido con un toque al comenzar el turno.", "Solicitas mantener la pantalla encendida y usar pantalla completa.", "Imprimes la vista actual y consultas la conexión."],
    },
  ],
  driver: [
    {
      id: "entregas",
      heading: "Tus entregas",
      lead: "Las entregas del día, y el botón que las va marcando.",
      linkable: false,
      diagram: "pedido",
      can: [
        "Ves las entregas del día con la dirección, el teléfono y qué lleva cada una.",
        "Avanzas cada una: “salió a reparto” y luego “entregado”.",
        "El cliente recibe el aviso solo en cada paso.",
      ],
      cant: ["Los pedidos de retiro, los pagos, los precios y el resto del panel: sólo ves tus entregas."],
      howTo: [
        {
          goal: "Hacer una entrega",
          steps: [
            "Abre la tarjeta: ahí tienes la dirección y el teléfono del cliente.",
            "Cuando sales con el pedido, toca el botón para marcar que va en camino.",
            "Al entregarlo, toca “Marcar entregado”. El cliente recibe el aviso.",
          ],
          warn: "Marca en el momento, no al final del día: el cliente está mirando el estado en su teléfono.",
        },
      ],
    },
  ],
};

/**
 * El vocabulario de la casa.
 *
 * La mitad de las dudas de alguien que entra nuevo no son de la aplicación:
 * son de las palabras. "Tentativa", "obrador" y "pre-order" significan algo
 * concreto aquí y en ningún sitio se decía cuál.
 */
export const GLOSSARY: GlossaryEntry[] = [
  { term: "Obrador", def: "El taller donde se hornea. Cuando el panel dice “obrador” habla de ustedes, no de una pantalla." },
  { term: "Medialuna", def: "La factura argentina que hacen. No es un croissant: más hojaldrada, levemente dulce y con glaseado." },
  { term: "Docena", def: "La unidad en la que se venden casi todas. Algunos productos se pueden pedir por media docena; eso lo decide el precio de ½ que le pongas al producto." },
  { term: "Pre-order", def: "El pedido que se encarga con antelación y confirmas tú por fuera del cobro inmediato. La otra vía es el checkout online, que cobra en el momento." },
  { term: "Fecha tentativa", def: "La fecha que eligió el cliente. Es una preferencia hasta que tú confirmas la definitiva desde “Gestionar”." },
  { term: "Zelle pendiente", def: "Un pedido que dice haberse pagado por Zelle y todavía no verificaste. Hasta que no lo marcas, para la app no está cobrado." },
  { term: "Comprobante", def: "La captura del pago que sube el cliente cuando paga por Zelle. Es lo que miras antes de dar el pago por bueno." },
  { term: "Mínimo", def: "La cantidad más chica que un CLIENTE puede pedir de un producto. No te aplica a ti en el pedido manual." },
  { term: "Tope de docenas", def: "Cuántas docenas aceptas por día. Cuando se llena, la tienda deja de tomar pedidos para esa fecha." },
  { term: "Badge", def: "La etiqueta de un cliente en su ficha. “Nuevo” y “Frecuente” se ponen solos; el resto los pones tú." },
  { term: "Mayorista", def: "Un cliente que compra para revender (un café, un negocio) y paga la segunda lista de precios, la que pones en cada producto dentro de Tienda online › Productos y precios. Se marca en el pedido, no en la tienda: los mayoristas no compran por la web." },
  { term: "Factura (Stripe)", def: "La que le mandas a un cliente desde “Gestionar” en su pedido. La crea y la manda Stripe con tus ajustes; la web sólo se la pide y luego se entera de si la pagaron." },
  { term: "Propina", def: "Lo que un cliente pagó de más y tú decidiste quedarte. Se anota desde su comprobante y cuenta como una venta más: entra en lo cobrado, en el ticket promedio y en el desglose por método. Se guarda aparte del total del pedido para que editarlo o reembolsarlo no la borre, y en Ventas se ve además en su propia línea." },
  { term: "Diferencia por cobrar", def: "Lo que falta de un pedido que creció después de haberse pagado. La app NUNCA la cobra sola: la anota, la enseña en la tarjeta del pedido, y la cobras tú por fuera." },
  { term: "Registro", def: "El historial de quién hizo qué en el panel. No se edita ni se borra." },
  { term: "Señalado", def: "Una acción del Registro que conviene mirar dos veces. No significa que esté mal: significa que importa." },
];


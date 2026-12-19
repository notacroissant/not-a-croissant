/**
 * EL CATÁLOGO DE LOS CORREOS QUE MANDA LA APLICACIÓN.
 *
 * Hasta ahora los correos eran invisibles desde el panel: se disparaban solos
 * desde diecisiete sitios del código y no había ninguna pantalla donde ver
 * cuáles existen, quién los recibe ni cómo apagar uno. La única forma de
 * enterarse de que la aplicación manda un correo era recibirlo.
 *
 * Este archivo es esa lista, y no tiene nada de Firebase ni de HTML a propósito:
 * lo puede leer el panel y lo puede leer el servidor, y se puede probar sin
 * abrir un navegador.
 *
 * Lo que NO está aquí es el texto de cada correo — eso vive en email.ts, que es
 * quien los arma. Aquí está lo que hay que saber para decidir: qué es, a quién
 * le llega, cuándo se dispara y qué se pierde si se apaga.
 */

/** Cada correo automático, por su nombre. */
export type CorreoId =
  | "pedido-recibido"
  | "comprobante-recibido"
  | "pago-confirmado"
  | "fecha-confirmada"
  | "estado-listo"
  | "estado-en-camino"
  | "estado-entregado"
  | "recordatorio-pago"
  | "recordatorio-carrito"
  | "pedido-semanal"
  | "pedido-actualizado"
  | "pedido-cancelado"
  | "reembolso"
  | "bienvenida-lista"
  | "nuevo-pedido"
  | "resumen-semanal"
  | "invitacion-equipo"
  | "aviso-error";

/** A quién le llega. Cambia dónde se agrupa y a qué lista de direcciones va. */
export type Destinatario = "cliente" | "equipo";

export interface DefCorreo {
  id: CorreoId;
  /** Cómo se llama en el panel. */
  nombre: string;
  quien: Destinatario;
  /** Qué lo dispara, escrito para quien no lee código. */
  cuando: string;
  /**
   * Qué se pierde al apagarlo. Va SIEMPRE, también en los inofensivos: un
   * interruptor sin consecuencia escrita al lado se apaga sin pensarlo, y hay
   * unos cuantos aquí que dejan a un cliente que acaba de pagar sin recibir
   * nada.
   */
  consecuencia: string;
  /** Un correo sin el cual algo se rompe no lleva interruptor. */
  apagable: boolean;
}

/**
 * Los correos, en el orden en que ocurren: primero el camino de un pedido de
 * principio a fin, después lo que llega al obrador y por último lo de una vez.
 * Ese orden es el que hace que la lista se pueda leer de arriba abajo sin
 * buscar: es el mismo recorrido que hace un pedido de verdad.
 */
export const CORREOS: DefCorreo[] = [
  {
    id: "pedido-recibido",
    nombre: "Pedido guardado · sin confirmar pago",
    quien: "cliente",
    cuando: "Cuando se guarda una orden durante el checkout, aunque falte terminar el pago o confirmar delivery.",
    consecuencia:
      "El cliente pierde el enlace de su orden guardada, los productos seleccionados y la explicación de si debe pagar o esperar la fecha.",
    apagable: true,
  },
  {
    id: "comprobante-recibido",
    nombre: "Recibimos tu comprobante",
    quien: "cliente",
    cuando: "Cuando un cliente sube la captura de su Zelle.",
    consecuencia:
      "El cliente sube la captura y no sabe si llegó. Suele terminar en un mensaje preguntando si la recibiste.",
    apagable: true,
  },
  {
    id: "pago-confirmado",
    nombre: "Pago confirmado",
    quien: "cliente",
    cuando: "Cuando marcas un Zelle como pagado, o cuando la tarjeta se cobra.",
    consecuencia: "Nadie le avisa al cliente de que su pago quedó bien.",
    apagable: true,
  },
  {
    id: "fecha-confirmada",
    nombre: "Fecha confirmada",
    quien: "cliente",
    cuando: "Cuando confirmas la fecha de un pedido que estaba como reserva.",
    consecuencia:
      "El cliente no se entera del día que le tocó, y si su pedido queda pendiente de pago tampoco le llega el enlace para pagarlo.",
    apagable: true,
  },
  {
    id: "estado-listo",
    nombre: "Tu pedido está listo",
    quien: "cliente",
    cuando: "Cuando avanzas un pedido a «Listo».",
    consecuencia: "Nadie le avisa de que puede pasar a buscarlo.",
    apagable: true,
  },
  {
    id: "estado-en-camino",
    nombre: "Tu pedido va en camino",
    quien: "cliente",
    cuando: "Cuando avanzas un pedido de delivery a «En camino».",
    consecuencia: "El cliente no sabe que el repartidor salió.",
    apagable: true,
  },
  {
    id: "estado-entregado",
    nombre: "Pedido entregado o retirado",
    quien: "cliente",
    cuando: "Cuando marcas un pedido como entregado.",
    consecuencia:
      "Se pierde el cierre de la conversación. Es el correo más prescindible de los tres de estado.",
    apagable: true,
  },
  {
    id: "recordatorio-carrito",
    nombre: "Recordatorio de carrito",
    quien: "cliente",
    cuando: "Solo si lo pide una cuenta verificada. Un correo a las 24 h si no hubo pedido. Máximo un correo comercial cada 30 días, incluidas las campañas.",
    consecuencia: "Desaparece la opción en la tienda y se cancelan los avisos de carrito pendientes.",
    apagable: true,
  },
  {
    id: "recordatorio-pago",
    nombre: "Recordatorio de pago",
    quien: "cliente",
    cuando: "Automático, cuando un pedido sin pagar se acerca a su fecha.",
    consecuencia:
      "Los pedidos sin pagar se caen solos al vencer sin que nadie haya avisado al cliente. Esto es dinero.",
    apagable: true,
  },
  {
    id: "pedido-semanal",
    nombre: "Pedido semanal reservado",
    quien: "cliente",
    cuando: "Automático, cuando se genera el pedido de una suscripción.",
    consecuencia:
      "Al cliente se le cobra o se le reserva un pedido que no pidió esa semana, y no se entera hasta que llega.",
    apagable: true,
  },
  {
    id: "pedido-actualizado",
    nombre: "Actualizamos tu pedido",
    quien: "cliente",
    cuando: "Cuando editas los productos o el descuento de un pedido.",
    consecuencia:
      "Le cambias el pedido a alguien y no queda constancia escrita de qué cambió ni de cuánto se le devuelve o se le queda debiendo.",
    apagable: true,
  },
  {
    id: "pedido-cancelado",
    nombre: "Pedido cancelado",
    quien: "cliente",
    cuando: "Cuando cancelas un pedido, o cuando vence sin pagar.",
    consecuencia: "El pedido desaparece sin que el cliente sepa por qué.",
    apagable: true,
  },
  {
    id: "reembolso",
    nombre: "Reembolso",
    quien: "cliente",
    cuando: "Cuando devuelves dinero, entero o en parte.",
    consecuencia:
      "Le devuelves dinero y no se lo dices. El cargo aparece en su tarjeta días después sin explicación, y eso es exactamente lo que hace que alguien abra una disputa.",
    apagable: true,
  },
  {
    id: "bienvenida-lista",
    nombre: "Bienvenida a la lista",
    quien: "cliente",
    cuando: "Cuando alguien deja su email en el newsletter.",
    consecuencia:
      "Se apunta a la lista y no recibe nada. Sin ese primer correo tampoco tiene de dónde darse de baja.",
    apagable: true,
  },
  {
    id: "nuevo-pedido",
    nombre: "Nuevo pedido",
    quien: "equipo",
    cuando: "Cada vez que entra un pedido.",
    consecuencia:
      "Te enteras de los pedidos sólo cuando abres el panel. Si entra uno de madrugada, no hay nada que te avise.",
    apagable: true,
  },
  {
    id: "resumen-semanal",
    nombre: "Resumen de la semana",
    quien: "equipo",
    cuando: "Cada lunes a las 8 o 9 de la mañana en Nueva York, según la temporada. Incluye la semana anterior de lunes a domingo.",
    consecuencia: "Dejas de recibir el resumen. Los números siguen estando en Ventas.",
    apagable: true,
  },
  {
    id: "invitacion-equipo",
    nombre: "Invitación al equipo",
    quien: "equipo",
    cuando: "Cuando invitas a alguien desde Ajustes › Equipo.",
    consecuencia:
      "El enlace para entrar viaja SÓLO por este correo. Apagarlo deja las invitaciones sin forma de llegar, así que no lleva interruptor.",
    apagable: false,
  },
  {
    id: "aviso-error",
    nombre: "Aviso de error",
    quien: "equipo",
    cuando: "Cuando algo del sistema falla por su cuenta.",
    consecuencia:
      "Es la única forma que tienes de enterarte de que algo se rompió sin que un cliente te lo cuente.",
    apagable: true,
  },
];

export const CORREOS_POR_ID: Record<CorreoId, DefCorreo> = Object.fromEntries(
  CORREOS.map((c) => [c.id, c])
) as Record<CorreoId, DefCorreo>;

export function esCorreoId(v: unknown): v is CorreoId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(CORREOS_POR_ID, v);
}

/**
 * Los apagados, saneados.
 *
 * Descarta lo que no sea un correo conocido: si un día se quita un correo del
 * código, su nombre se queda escrito en el documento de ajustes para siempre, y
 * ese resto no puede apagar nada por accidente. Y un correo sin interruptor no
 * se puede apagar ni escribiendo su nombre a mano en la base de datos — el
 * interruptor no es sólo de la pantalla.
 */
export function correosApagados(d: Record<string, unknown> | undefined | null): CorreoId[] {
  const bruto = (d ?? {}).apagados;
  if (!Array.isArray(bruto)) return [];
  return bruto.filter((x): x is CorreoId => esCorreoId(x) && CORREOS_POR_ID[x].apagable);
}

export function estaApagado(d: Record<string, unknown> | undefined | null, id: CorreoId): boolean {
  return correosApagados(d).includes(id);
}

/** Tope de direcciones que reciben los avisos internos. */
export const MAX_AVISOS_INTERNOS = 10;

/**
 * Las direcciones que reciben los avisos internos, saneadas.
 *
 * ESTA LISTA NO DA ACCESO A NADA, y ese es el motivo de que exista.
 *
 * Antes los avisos internos iban a `ADMIN_EMAILS`, la variable del servidor —
 * que es también la lista que decide QUIÉN ENTRA AL PANEL COMO ADMIN. Con una
 * sola lista, añadir al contador para que reciba el resumen semanal le habría
 * abierto los pedidos, los clientes y los reembolsos. Son dos preguntas
 * distintas —a quién le aviso y en quién confío— y ahora son dos listas.
 */
export function avisosInternos(d: Record<string, unknown> | undefined | null): string[] {
  const bruto = (d ?? {}).avisosInternos;
  if (!Array.isArray(bruto)) return [];
  const vistas = new Set<string>();
  const limpias: string[] = [];
  for (const x of bruto) {
    if (typeof x !== "string") continue;
    const e = x.trim().toLowerCase();
    // Deliberadamente simple: es una dirección que escribe la dueña para
    // avisarse a sí misma, no una que llega de fuera. Lo que importa es no
    // guardar basura ni repetidos.
    if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) || e.length > 254) continue;
    if (vistas.has(e)) continue;
    vistas.add(e);
    limpias.push(e);
    if (limpias.length >= MAX_AVISOS_INTERNOS) break;
  }
  return limpias;
}

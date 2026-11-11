/**
 * QUÉ DECIRLE A LA DUEÑA CUANDO SE PRUEBA EL CALENDARIO.
 *
 * Hasta ahora, un calendario mal configurado fallaba en silencio: los avisos
 * van a `console.warn`, que acaba en los registros de Vercel, que ella no abre
 * nunca. El resultado práctico era que la única forma de saber si funcionaba
 * era hacer un pedido de verdad y mirar el calendario — y si no aparecía, no
 * había forma de saber por qué.
 *
 * Esto traduce el fallo técnico a lo que hay que HACER. Va aparte y sin
 * Firebase para poder probarlo: son las frases que decide si alguien se pasa
 * media tarde buscando en el sitio equivocado.
 */

export type ResultadoPrueba =
  | { estado: "sin-configurar" }
  | { estado: "sin-credencial" }
  | { estado: "no-llega" }
  /**
   * `motivo` es lo que Google pone en `error.errors[0].reason`. Sin él, todos
   * los 403 se leen igual — y no lo son: "la API está apagada" y "no tienes
   * permiso en el calendario" comparten código y no comparten arreglo.
   */
  | { estado: "http"; code: number; motivo?: string }
  | { estado: "ok" };

export interface Veredicto {
  ok: boolean;
  titulo: string;
  detalle: string;
  /** Qué hacer ahora. Vacío cuando no hay nada que hacer. */
  queHacer: string;
}

export function veredictoDePrueba(r: ResultadoPrueba): Veredicto {
  switch (r.estado) {
    case "ok":
      return {
        ok: true,
        titulo: "Funciona.",
        detalle:
          "Se escribió un evento de prueba en el calendario y se pudo volver a leer. Míralo: en el día de hoy tiene que aparecer «Prueba — Not a Croissant».",
        queHacer: "Cuando lo veas, quítalo con el botón de abajo. Los pedidos de delivery y pickup con fecha se escriben solos.",
      };

    case "sin-configurar":
      return {
        ok: false,
        titulo: "El calendario está apagado.",
        detalle: "No hay ningún calendario puesto, así que la aplicación no intenta escribir en ninguno.",
        queHacer:
          "Falta la variable GOOGLE_CALENDAR_ID en Vercel. Está en Google Calendar → Configuración del calendario → Integrar el calendario → ID del calendario.",
      };

    case "sin-credencial":
      return {
        ok: false,
        titulo: "La aplicación no puede identificarse con Google.",
        detalle: "No es el calendario: es la cuenta de servicio de Firebase, que falta o está mal en el servidor.",
        queHacer: "Revisa FIREBASE_ADMIN_CLIENT_EMAIL y FIREBASE_ADMIN_PRIVATE_KEY en Vercel.",
      };

    case "no-llega":
      return {
        ok: false,
        titulo: "Google no contestó.",
        detalle: "La petición se cortó antes de tiempo. Suele ser pasajero y no dice nada de tu configuración.",
        queHacer: "Prueba otra vez en un minuto. Si sigue igual, es de Google y no tuyo.",
      };

    case "http":
      return deCodigo(r.code, r.motivo);
  }
}

/**
 * La API de Calendar hay que encenderla aparte.
 *
 * Un proyecto de Firebase trae encendidas las suyas —Firestore, Storage,
 * Auth—, pero Calendar es de Google Workspace y no viene con ellas. Apagada,
 * Google contesta 403: el mismo código que "no tienes permiso en este
 * calendario". Sin mirar el motivo, las dos se leen igual, y arreglar la que no
 * es no cambia nada — que es exactamente lo que pasa cuando alguien se pelea
 * una hora con los permisos de compartir.
 */
const API_APAGADA = new Set(["accessNotConfigured", "SERVICE_DISABLED", "forbidden.accessNotConfigured"]);

function deCodigo(code: number, motivo?: string): Veredicto {
  if (code === 403 && motivo && API_APAGADA.has(motivo)) {
    return {
      ok: false,
      titulo: "La API de Calendar está apagada en tu proyecto.",
      detalle:
        "No es el permiso del calendario ni con quién lo compartiste: es que el proyecto no tiene encendida la API de Google Calendar. Un proyecto de Firebase trae encendidas las suyas, pero Calendar es de Workspace y viene aparte. Google contesta con el mismo código que si faltara un permiso, por eso despista tanto.",
      queHacer:
        "En console.cloud.google.com, con el proyecto not-acroissant elegido: APIs y servicios → Biblioteca → busca «Google Calendar API» → Habilitar. Tarda un par de minutos en aplicarse y después vuelve a probar aquí.",
    };
  }
  // 404 y 403 son los dos que se van a ver de verdad, y son los que más se
  // confunden. Se separan con todas las letras.
  if (code === 404) {
    return {
      ok: false,
      titulo: "Google no encuentra ese calendario.",
      detalle:
        "Y aquí está lo que despista: Google responde lo mismo cuando el identificador está mal que cuando el calendario existe pero no está compartido con la aplicación. No distingue entre «no existe» y «no lo puedes ver».",
      queHacer:
        "Comprueba las dos cosas. Que el calendario esté compartido con el email de la cuenta de servicio, con permiso para «Hacer cambios en los eventos». Y que GOOGLE_CALENDAR_ID sea el ID de verdad —una cadena larga que acaba en @group.calendar.google.com— y no el nombre que le pusiste.",
    };
  }
  if (code === 403) {
    return {
      ok: false,
      titulo: "El calendario existe, pero no se puede escribir en él.",
      detalle: "La aplicación llega hasta el calendario y Google le dice que no tiene permiso para cambiar nada.",
      queHacer:
        "En Configuración del calendario → Compartir con determinadas personas, la cuenta de servicio tiene que estar con «Hacer cambios en los eventos». Si está como «Ver todos los detalles», no alcanza.",
    };
  }
  if (code === 401) {
    return {
      ok: false,
      titulo: "Google rechazó la credencial.",
      detalle: "La cuenta de servicio existe pero Google no la acepta.",
      queHacer: "Suele ser una clave privada caducada o mal pegada. Genera una nueva en Firebase y actualízala en Vercel.",
    };
  }
  if (code === 400) {
    return {
      ok: false,
      titulo: "Google rechazó la petición.",
      detalle: "El calendario responde, pero algo de lo que se le manda no le cuadra.",
      queHacer: "Mándame una captura de esta pantalla: esto es un fallo del código, no de tu configuración.",
    };
  }
  return {
    ok: false,
    titulo: `Google respondió con un error ${code}.`,
    detalle: "No es ninguno de los fallos habituales de configuración.",
    queHacer:
      code >= 500
        ? "Un 500 es de Google, no tuyo. Prueba otra vez dentro de un rato."
        : "Mándame una captura de esta pantalla y lo miro.",
  };
}


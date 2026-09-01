/**
 * CÓMO SE PONE ESTA WEB EN LA PANTALLA DE INICIO, SEGÚN DÓNDE ESTÉ ABIERTA.
 *
 * La página ya es instalable —el manifest está puesto desde hace tiempo— pero
 * no había nada que se lo dijera a nadie. Y no basta con un botón, porque
 * instalar significa una cosa distinta en cada sitio:
 *
 *  - En **Android**, el navegador avisa de que se puede instalar y se le puede
 *    pedir el diálogo de siempre. Un botón basta.
 *  - En **iPhone no hay ninguna forma de pedirlo**. Apple no ofrece esa API:
 *    lo único que se puede hacer es explicarle dónde tocar. Un botón
 *    "Instalar" en un iPhone es un botón que no hace nada.
 *  - Y dentro del **navegador de Instagram** —que es por donde entra media
 *    pastelería— NO SE PUEDE en absoluto, ni tocando nada. Hay que salir a
 *    Safari o a Chrome primero. Ese caso, si no se detecta, deja a la persona
 *    buscando un botón "Compartir" que en esa pantalla no existe.
 *
 * Esto vive aparte del componente y sin tocar `window` para poder probarlo:
 * son cuatro caminos distintos y equivocarse en uno significa dar
 * instrucciones imposibles de seguir.
 */

export type ComoInstalar =
  /** Ya está puesta en la pantalla de inicio: no hay nada que ofrecer. */
  | "ya-instalada"
  /** Android con el diálogo disponible: un botón y ya. */
  | "android"
  /** iPhone en Safari: se explica dónde tocar. */
  | "ios-safari"
  /** iPhone en Chrome/Firefox: tampoco se puede; hay que abrirlo en Safari. */
  | "ios-otro-navegador"
  /** Dentro de Instagram, Facebook o TikTok: primero hay que salir de ahí. */
  | "navegador-de-app"
  /** Escritorio, o cualquier sitio donde esto no aporta nada. */
  | "no-ofrecer";

export interface Entorno {
  userAgent: string;
  /** Si el navegador ya la abrió como aplicación. */
  standalone: boolean;
  /** Si Android ya nos dio el evento para pedir la instalación. */
  hayPrompt: boolean;
}

const esIOS = (ua: string) => /iPad|iPhone|iPod/i.test(ua);
const esAndroid = (ua: string) => /Android/i.test(ua);

/**
 * Los navegadores metidos dentro de otra aplicación.
 *
 * Instagram y Facebook se anuncian con su nombre o con `FBAN`/`FBAV`; TikTok
 * con `musical_ly` o `BytedanceWebview`. Ninguno puede añadir a la pantalla de
 * inicio, den la vuelta que den a sus menús.
 */
const esNavegadorDeApp = (ua: string) =>
  /Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|Line\//i.test(ua);

/** En iOS, todo es Safari por dentro, así que los otros se detectan por su marca. */
const esSafariEnIOS = (ua: string) => !/CriOS|FxiOS|EdgiOS|OPiOS|mercury/i.test(ua);

export function comoInstalar(e: Entorno): ComoInstalar {
  const ua = e.userAgent || "";
  // Lo primero de todo: si ya está instalada, no se ofrece nada. Un aviso para
  // instalar algo que ya está instalado es la forma más rápida de que alguien
  // deje de leer los avisos.
  if (e.standalone) return "ya-instalada";

  // El navegador de una app va ANTES que el sistema: dentro de Instagram, un
  // iPhone no puede instalar nada, y decirle que toque Compartir sería mandarlo
  // a buscar un botón que en esa pantalla no está.
  if (esNavegadorDeApp(ua)) {
    return esIOS(ua) || esAndroid(ua) ? "navegador-de-app" : "no-ofrecer";
  }

  if (esIOS(ua)) return esSafariEnIOS(ua) ? "ios-safari" : "ios-otro-navegador";

  // En Android sólo se ofrece cuando el navegador YA dijo que se puede. Sin el
  // evento, el botón abriría un diálogo que no existe.
  if (esAndroid(ua)) return e.hayPrompt ? "android" : "no-ofrecer";

  // En escritorio se puede instalar, pero nadie quiere un icono de una
  // pastelería en el escritorio del trabajo. Esto es para el teléfono.
  return "no-ofrecer";
}

/** ¿Se enseña el aviso? */
export function seOfrece(c: ComoInstalar): boolean {
  return c !== "ya-instalada" && c !== "no-ofrecer";
}

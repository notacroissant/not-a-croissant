"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/context/I18nContext";
import { comoInstalar, seOfrece, type ComoInstalar } from "@/lib/instalarApp";

/** El evento que Chrome guarda para poder pedir la instalación más tarde. */
interface PromptDeInstalacion extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const CLAVE = "nac-instalar-descartado";
/** Un "ahora no" dura un mes. Volver a preguntar al día siguiente es acosar. */
const DESCANSO_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * Lo que se espera antes de aparecer.
 *
 * Nada más entrar, nadie sabe todavía si le interesa la tienda: un aviso ahí es
 * un obstáculo entre alguien y las medialunas. Ocho segundos es tiempo de haber
 * mirado dos productos.
 */
const ESPERA_MS = 8_000;

/** El botón de compartir de iOS, dibujado: hay que señalarlo, no describirlo. */
function IconoCompartir() {
  return (
    <svg width="15" height="19" viewBox="0 0 15 19" fill="none" aria-hidden="true" style={{ flex: "none", verticalAlign: "-3px" }}>
      <path d="M7.5 1v11M7.5 1 4 4.5M7.5 1 11 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 8H1.75v9.25h11.5V8H12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * «PONLA EN TU TELÉFONO», PARA QUIEN NO SABE QUE SE PUEDE.
 *
 * La web ya era instalable —el manifest lleva puesto meses— pero no había nada
 * que se lo dijera a nadie, así que en la práctica no lo era.
 *
 * Lo que hace que esto no sea un banner cualquiera es que **instalar significa
 * algo distinto en cada teléfono**, y el mensaje equivocado es peor que ninguno:
 *
 *  - En Android se puede pedir el diálogo del sistema. Un botón.
 *  - En iPhone NO EXISTE esa API. Sólo se puede señalar dónde tocar, y por eso
 *    se dibuja el icono de Compartir en vez de describirlo con palabras.
 *  - Dentro del navegador de Instagram no se puede en absoluto. Y por ahí entra
 *    media pastelería: sin detectarlo, se estaría mandando a la gente a buscar
 *    un botón que en esa pantalla no existe.
 *
 * La decisión de cuál de los cuatro casos es vive en lib/instalarApp.ts, con
 * sus tests. Aquí sólo se pinta.
 */
export default function InstalarApp() {
  const { t } = useI18n();
  const [caso, setCaso] = useState<ComoInstalar>("no-ofrecer");
  const [prompt, setPrompt] = useState<PromptDeInstalacion | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Un "ahora no" reciente manda sobre todo lo demás.
    try {
      const cuando = Number(localStorage.getItem(CLAVE) || 0);
      if (cuando && Date.now() - cuando < DESCANSO_MS) return;
    } catch {
      /* modo privado: se ofrece igual, simplemente no se recuerda */
    }

    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches === true ||
      // Safari en iOS no implementa display-mode y usa esto suyo.
      (navigator as Navigator & { standalone?: boolean }).standalone === true;

    const decidir = (hayPrompt: boolean) =>
      setCaso(comoInstalar({ userAgent: navigator.userAgent, standalone, hayPrompt }));

    // Puede que Chrome ya avisara antes de que esto existiera: el script del
    // layout lo guarda ahí para que no se pierda.
    const guardado = (window as Window & { __nacInstall?: PromptDeInstalacion }).__nacInstall ?? null;
    if (guardado) setPrompt(guardado);
    decidir(!!guardado);

    const alPoder = (e: Event) => {
      // Sin esto Chrome enseña su propia barra, y saldrían dos avisos a la vez
      // diciendo lo mismo.
      e.preventDefault();
      setPrompt(e as PromptDeInstalacion);
      decidir(true);
    };
    window.addEventListener("beforeinstallprompt", alPoder);

    // `espera` y no `t`: en este componente `t` ya es el traductor, y dentro del
    // efecto lo taparía. Hoy no rompe nada, pero es la clase de nombre que se
    // rompe el día que alguien añada una línea con texto aquí dentro.
    const espera = setTimeout(() => setVisible(true), ESPERA_MS);
    return () => {
      window.removeEventListener("beforeinstallprompt", alPoder);
      clearTimeout(espera);
    };
  }, []);

  function descartar() {
    try {
      localStorage.setItem(CLAVE, String(Date.now()));
    } catch {
      /* da igual: se cierra igual, sólo que puede volver */
    }
    setVisible(false);
  }

  async function instalar() {
    if (!prompt) return;
    await prompt.prompt();
    // Acepte o no, no se vuelve a preguntar: si dijo que no en el diálogo del
    // sistema, repetírselo desde la página es insistir dos veces por lo mismo.
    await prompt.userChoice.catch(() => null);
    descartar();
  }

  if (!visible || !seOfrece(caso)) return null;

  return (
    <div
      // Va entre el contenido y la barra de abajo, no encima: flotando taparía
      // el botón de pedir, que es lo único que esta pantalla tiene que hacer.
      style={{
        flex: "none",
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        padding: "11px 14px",
        borderTop: "1px solid var(--line)",
        background: "var(--cream-alt)",
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.3 }}>{t("install.title")}</div>
        <div style={{ fontSize: 12.5, lineHeight: 1.45, color: "var(--text-faint)", marginTop: 2 }}>
          {caso === "android" ? (
            t("install.why")
          ) : caso === "ios-safari" ? (
            <>
              <IconoCompartir /> {t("install.iosSafari")}
            </>
          ) : caso === "ios-otro-navegador" ? (
            t("install.iosOtro")
          ) : (
            t("install.enApp")
          )}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap: 4, flex: "none" }}>
        {caso === "android" && (
          <button
            type="button"
            onClick={() => void instalar()}
            className="btn btn-terracotta"
            style={{ minHeight: 40, padding: "0 16px", fontSize: 13, borderRadius: "var(--radius-control)" }}
          >
            {t("install.android")}
          </button>
        )}
        <button
          type="button"
          onClick={descartar}
          style={{
            minHeight: 40,
            padding: "0 10px",
            background: "none",
            border: 0,
            fontSize: 12.5,
            fontWeight: 600,
            color: "var(--text-faint)",
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          {t("install.close")}
        </button>
      </div>
    </div>
  );
}

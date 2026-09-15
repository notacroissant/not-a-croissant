"use client";
import EmailHistory from "./EmailHistory";

import { useMemo, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { IconLabel } from "@/components/ui/Icon";
import { CORREOS, MAX_AVISOS_INTERNOS, type CorreoId, type DefCorreo } from "@/lib/correos";
import { LOCALES, type Locale } from "@/lib/i18n";

export interface CorreosActions {
  list: () => Promise<{ apagados: CorreoId[]; avisosInternos: string[] }>;
  /** Devuelve null si guardó, o el error en español que mandó la API. */
  save: (cambios: { apagados: CorreoId[]; avisosInternos: string[] }) => Promise<string | null>;
  /** El correo tal y como le llega a quien lo recibe. */
  preview: (correo: CorreoId, idioma: Locale) => Promise<{ asunto: string; html: string } | null>;
}

const LOCALE_LABEL: Record<Locale, string> = { es: "Español", en: "English" };

/** Los correos que existen en los dos idiomas. El resto son sólo para casa. */
const SOLO_ESPANOL = new Set<CorreoId>(["nuevo-pedido", "resumen-semanal", "aviso-error"]);

/**
 * LOS CORREOS QUE MANDA LA APLICACIÓN.
 *
 * La pantalla existe porque hasta ahora no había ninguna: diecisiete sitios del
 * código mandaban correos y la única forma de enterarse de que uno existía era
 * recibirlo. No se podía ver qué decía sin provocarlo, ni apagar el que
 * sobraba, ni mandarle una copia del resumen semanal a nadie más.
 *
 * Tres decisiones:
 *
 * 1. **La vista previa es el correo, no una descripción.** La arma el mismo
 *    código que manda, con datos de ejemplo. Una copia escrita a mano en el
 *    panel se desincroniza el primer día que alguien cambie una frase.
 *
 * 2. **La consecuencia va escrita al lado del interruptor, siempre.** Varios de
 *    estos correos son lo único que recibe alguien que acaba de pagar. Un
 *    interruptor sin consecuencia escrita se apaga sin pensarlo.
 *
 * 3. **Nada se guarda hasta darle a Guardar.** Un toque de más en un teléfono
 *    no puede dejar sin confirmación a quien compre esta tarde.
 */
export default function CorreosTab({ actions }: { actions: CorreosActions }) {
  const [apagados, setApagados] = useState<CorreoId[]>([]);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [guardado, setGuardado] = useState<{ apagados: CorreoId[]; avisos: string[] } | null>(null);
  const [nueva, setNueva] = useState("");
  const [cargado, setCargado] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState("");
  const [viendo, setViendo] = useState<DefCorreo | null>(null);

  if (!cargado) {
    setCargado(true);
    void actions
      .list()
      .then((d) => {
        setApagados(d.apagados);
        setAvisos(d.avisosInternos);
        setGuardado({ apagados: d.apagados, avisos: d.avisosInternos });
      })
      .catch(() => setError("No se pudieron cargar los ajustes de correo."));
  }

  const mismo = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const hayCambios =
    guardado !== null && (!mismo(apagados, guardado.apagados) || !mismo(avisos, guardado.avisos));

  const { deClientes, deCasa } = useMemo(
    () => ({
      deClientes: CORREOS.filter((c) => c.quien === "cliente"),
      deCasa: CORREOS.filter((c) => c.quien === "equipo"),
    }),
    []
  );

  function alternar(id: CorreoId) {
    setHecho("");
    setApagados((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function agregarDireccion() {
    const e = nueva.trim().toLowerCase();
    setError("");
    if (!e) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) {
      setError("Eso no parece una dirección de correo.");
      return;
    }
    if (avisos.includes(e)) {
      setError("Esa dirección ya está en la lista.");
      return;
    }
    if (avisos.length >= MAX_AVISOS_INTERNOS) {
      setError(`Como mucho ${MAX_AVISOS_INTERNOS} direcciones.`);
      return;
    }
    setAvisos([...avisos, e]);
    setNueva("");
    setHecho("");
  }

  async function guardar() {
    setBusy(true);
    setError("");
    setHecho("");
    const err = await actions.save({ apagados, avisosInternos: avisos });
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    setGuardado({ apagados, avisos });
    setHecho("Guardado.");
  }

  /**
   * Lo que va a pasar al guardar, con nombre y apellido.
   *
   * Decía "2 correos apagados", que es el total y no el cambio: apagando uno
   * más se leía igual que si estuvieras apagando dos de golpe. Junto a un botón
   * que cambia lo que reciben tus clientes, la frase tiene que nombrar lo que
   * se toca.
   */
  const nombreDe = (id: CorreoId) => CORREOS.find((c) => c.id === id)?.nombre ?? id;
  const vasAApagar = guardado ? apagados.filter((c) => !guardado.apagados.includes(c)) : [];
  const vasAEncender = guardado ? guardado.apagados.filter((c) => !apagados.includes(c)) : [];
  const cambianDirecciones = guardado !== null && !mismo(avisos, guardado.avisos);
  const queCambia = [
    vasAApagar.length ? `Vas a apagar: ${vasAApagar.map(nombreDe).join(", ")}.` : "",
    vasAEncender.length ? `Vas a encender: ${vasAEncender.map(nombreDe).join(", ")}.` : "",
    cambianDirecciones ? "Cambias a quién llegan los avisos internos." : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingBottom: hayCambios ? 92 : 24 }}>
      <EmailHistory />
      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "var(--text-faint)" }}>
        Todo lo que la aplicación manda sola. Con <b>Ver</b> se abre el correo tal como le llega a
        quien lo recibe — no un resumen, el correo.
      </p>

      <Grupo
        titulo="A tus clientes"
        pie="Estos salen solos cuando pasa algo con un pedido."
        correos={deClientes}
        apagados={apagados}
        onAlternar={alternar}
        onVer={setViendo}
      />

      <Grupo
        titulo="A ti y a tu equipo"
        pie="Los avisos internos. Abajo eliges a qué direcciones llegan."
        correos={deCasa}
        apagados={apagados}
        onAlternar={alternar}
        onVer={setViendo}
      />

      <Destinatarios
        avisos={avisos}
        nueva={nueva}
        setNueva={setNueva}
        onAgregar={agregarDireccion}
        onQuitar={(e) => setAvisos(avisos.filter((x) => x !== e))}
      />

      {error && (
        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--terracotta)" }}>
          <IconLabel name="alert" size={13}>{error}</IconLabel>
        </div>
      )}
      {hecho && !hayCambios && (
        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text-faint)" }}>
          <IconLabel name="check" size={13}>{hecho}</IconLabel>
        </div>
      )}

      {/* La barra sólo aparece si hay algo que guardar, y dice CUÁNTO se va a
          apagar: "Guardar" a secas no avisa de que tres clientes dejan de
          recibir su confirmación. */}
      {hayCambios && (
        <div
          style={{
            position: "fixed",
            left: 0,
            right: 0,
            bottom: "calc(64px + env(safe-area-inset-bottom, 0px))",
            padding: "10px 20px",
            background: "var(--cream)",
            borderTop: "1px solid rgb(var(--ink-rgb) / .1)",
            display: "flex",
            alignItems: "center",
            gap: 12,
            zIndex: 40,
          }}
        >
          <div style={{ flex: 1, fontSize: 12, lineHeight: 1.35, color: "var(--text-faint)" }}>{queCambia}</div>
          <button
            type="button"
            onClick={() => void guardar()}
            disabled={busy}
            className="btn"
            style={{
              minHeight: 44,
              padding: "0 20px",
              borderRadius: 999,
              border: 0,
              background: "var(--terracotta)",
              color: "#fff",
              fontSize: 14,
              fontWeight: 700,
              cursor: busy ? "wait" : "pointer",
              opacity: busy ? 0.6 : 1,
            }}
          >
            {busy ? "Guardando…" : "Guardar"}
          </button>
        </div>
      )}

      <VistaPrevia correo={viendo} onClose={() => setViendo(null)} preview={actions.preview} />
    </div>
  );
}

function Grupo({
  titulo,
  pie,
  correos,
  apagados,
  onAlternar,
  onVer,
}: {
  titulo: string;
  pie: string;
  correos: DefCorreo[];
  apagados: CorreoId[];
  onAlternar: (id: CorreoId) => void;
  onVer: (c: DefCorreo) => void;
}) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase", color: "var(--text-faint)" }}>
        {titulo}
      </h3>
      <p style={{ margin: "-2px 0 4px", fontSize: 12.5, color: "var(--text-faint)" }}>{pie}</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {correos.map((c) => (
          <Fila key={c.id} correo={c} apagado={apagados.includes(c.id)} onAlternar={onAlternar} onVer={onVer} />
        ))}
      </div>
    </section>
  );
}

function Fila({
  correo,
  apagado,
  onAlternar,
  onVer,
}: {
  correo: DefCorreo;
  apagado: boolean;
  onAlternar: (id: CorreoId) => void;
  onVer: (c: DefCorreo) => void;
}) {
  return (
    <div
      style={{
        background: "var(--card)",
        border: "1px solid rgb(var(--ink-rgb) / .1)",
        borderRadius: 14,
        padding: "12px 13px",
        display: "flex",
        flexDirection: "column",
        gap: 7,
        opacity: apagado ? 0.72 : 1,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.25 }}>{correo.nombre}</div>
          <div style={{ fontSize: 12.5, lineHeight: 1.4, color: "var(--text-faint)", marginTop: 2 }}>{correo.cuando}</div>
        </div>
        {correo.apagable ? (
          <Interruptor encendido={!apagado} etiqueta={correo.nombre} onChange={() => onAlternar(correo.id)} />
        ) : (
          <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-faint)", border: "1px solid rgb(var(--ink-rgb) / .18)", borderRadius: 999, padding: "4px 9px", whiteSpace: "nowrap" }}>
            Siempre
          </span>
        )}
      </div>

      {/* La consecuencia sólo cuando está apagado (o cuando no se puede apagar).
          Encendido, leerla trece veces seguidas convierte la pantalla en un
          muro de advertencias y deja de leerse ninguna. */}
      {(apagado || !correo.apagable) && (
        <div
          style={{
            fontSize: 12,
            lineHeight: 1.45,
            color: apagado ? "var(--terracotta)" : "var(--text-faint)",
            fontWeight: apagado ? 600 : 400,
          }}
        >
          <IconLabel name={apagado ? "alert" : "lock"} size={12}>{correo.consecuencia}</IconLabel>
        </div>
      )}

      <button
        type="button"
        onClick={() => onVer(correo)}
        style={{
          alignSelf: "flex-start",
          display: "inline-flex",
          alignItems: "center",
          minHeight: 40,
          background: "none",
          border: 0,
          padding: "0 4px 0 0",
          fontSize: 12.5,
          fontWeight: 700,
          color: "var(--terracotta)",
          cursor: "pointer",
        }}
      >
        <IconLabel name="mail" size={13}>Ver el correo</IconLabel>
      </button>
    </div>
  );
}

/** Un interruptor de verdad: un checkbox con aspecto, no un div que se toca. */
function Interruptor({
  encendido,
  etiqueta,
  onChange,
}: {
  encendido: boolean;
  etiqueta: string;
  onChange: () => void;
}) {
  return (
    <label
      className="switch"
      style={{ display: "inline-flex", alignItems: "center", minHeight: 40, cursor: "pointer", flex: "none" }}
      title={encendido ? "Se manda" : "Apagado"}
    >
      {/* El checkbox de verdad, encima de la pastilla y transparente. Estaba
          `position:absolute` sin nada relativo alrededor, así que el navegador
          lo colocaba respecto a la página: al tabular, el recuadro de foco
          aparecía en la esquina de arriba y no en el interruptor. */}
      <input
        type="checkbox"
        checked={encendido}
        onChange={onChange}
        aria-label={`Mandar «${etiqueta}»`}
      />
      <span
        aria-hidden="true"
        style={{
          width: 44,
          height: 26,
          borderRadius: 999,
          background: encendido ? "var(--terracotta)" : "rgb(var(--ink-rgb) / .2)",
          display: "inline-flex",
          alignItems: "center",
          padding: 3,
          transition: "background .15s ease",
        }}
      >
        <span
          style={{
            width: 20,
            height: 20,
            borderRadius: 999,
            background: "#fff",
            transform: `translateX(${encendido ? 18 : 0}px)`,
            transition: "transform .15s ease",
            boxShadow: "0 1px 3px rgb(0 0 0 / .25)",
          }}
        />
      </span>
    </label>
  );
}

function Destinatarios({
  avisos,
  nueva,
  setNueva,
  onAgregar,
  onQuitar,
}: {
  avisos: string[];
  nueva: string;
  setNueva: (v: string) => void;
  onAgregar: () => void;
  onQuitar: (e: string) => void;
}) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 9 }}>
      <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase", color: "var(--text-faint)" }}>
        Quién recibe los avisos internos
      </h3>
      <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "var(--text-faint)" }}>
        Nuevo pedido, resumen de la semana y avisos de error. <b>Estar en esta lista no da acceso al
        panel</b>: sólo recibe copias. Para que alguien entre al panel, invítalo desde Ajustes › Equipo.
      </p>

      {avisos.length === 0 && (
        <div style={{ fontSize: 12.5, lineHeight: 1.5, color: "var(--text-faint)", background: "var(--cream-alt)", borderRadius: 12, padding: "10px 12px" }}>
          Vacía. Los avisos van a las direcciones que estén puestas en Vercel (la variable
          <code style={{ fontSize: 11.5 }}> ADMIN_EMAILS</code>), que es como funcionaba hasta ahora.
          En cuanto añadas una aquí, mandan estas y sólo estas.
        </div>
      )}

      {avisos.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {avisos.map((e) => (
            <div
              key={e}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                background: "var(--card)",
                border: "1px solid rgb(var(--ink-rgb) / .1)",
                borderRadius: 12,
                padding: "8px 8px 8px 12px",
              }}
            >
              <span style={{ flex: 1, minWidth: 0, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e}</span>
              <button
                type="button"
                onClick={() => onQuitar(e)}
                aria-label={`Quitar ${e}`}
                style={{ display: "inline-flex", alignItems: "center", minHeight: 40, minWidth: 40, justifyContent: "center", background: "none", border: 0, color: "var(--text-faint)", cursor: "pointer" }}
              >
                <IconLabel name="x" size={14}>{""}</IconLabel>
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: 8 }}>
        <input
          type="email"
          inputMode="email"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={nueva}
          onChange={(e) => setNueva(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onAgregar();
            }
          }}
          placeholder="nombre@ejemplo.com"
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 44,
            padding: "0 13px",
            borderRadius: 12,
            border: "1px solid rgb(var(--ink-rgb) / .18)",
            background: "var(--card)",
            fontSize: 15,
          }}
        />
        <button
          type="button"
          onClick={onAgregar}
          className="btn"
          style={{ minHeight: 44, padding: "0 16px", borderRadius: 12, border: "1.5px solid var(--terracotta)", background: "transparent", color: "var(--terracotta)", fontSize: 13.5, fontWeight: 700, cursor: "pointer", flex: "none" }}
        >
          Añadir
        </button>
      </div>
    </section>
  );
}

function VistaPrevia({
  correo,
  onClose,
  preview,
}: {
  correo: DefCorreo | null;
  onClose: () => void;
  preview: CorreosActions["preview"];
}) {
  const [idioma, setIdioma] = useState<Locale>("es");
  const [datos, setDatos] = useState<{ asunto: string; html: string } | null>(null);
  const [pidiendo, setPidiendo] = useState<string>("");
  const [alto, setAlto] = useState(420);

  const clave = correo ? `${correo.id}|${idioma}` : "";
  if (correo && pidiendo !== clave) {
    setPidiendo(clave);
    setDatos(null);
    setAlto(420);
    void preview(correo.id, idioma).then(setDatos);
  }

  const bilingue = correo ? !SOLO_ESPANOL.has(correo.id) : false;

  return (
    <Sheet
      open={correo !== null}
      onClose={() => {
        setIdioma("es");
        setPidiendo("");
        setDatos(null);
        onClose();
      }}
      title={correo?.nombre ?? ""}
      subtitle={correo ? `Le llega ${correo.quien === "cliente" ? "al cliente" : "a tu equipo"}. ${correo.cuando}` : ""}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {bilingue && (
          <div style={{ display: "flex", gap: 4, background: "var(--cream-alt)", borderRadius: 999, padding: 4 }}>
            {LOCALES.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setIdioma(l)}
                className="btn"
                aria-current={idioma === l ? "true" : undefined}
                style={{
                  flex: 1,
                  minHeight: 40,
                  borderRadius: 999,
                  border: 0,
                  background: idioma === l ? "#fff" : "transparent",
                  color: idioma === l ? "var(--terracotta)" : "var(--text-faint)",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {LOCALE_LABEL[l]}
              </button>
            ))}
          </div>
        )}

        {!bilingue && (
          <div style={{ fontSize: 12, color: "var(--text-faint)" }}>Este correo es sólo para casa, así que va sólo en español.</div>
        )}

        <div>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase", color: "var(--text-faint)" }}>Asunto</div>
          <div style={{ fontSize: 14, fontWeight: 600, marginTop: 3, wordBreak: "break-word" }}>
            {datos ? datos.asunto : "…"}
          </div>
        </div>

        {/* En un iframe, y aislado: el correo trae su propio <html> con sus
            estilos, y soltarlo en la página se los llevaría por delante.
            `allow-same-origin` SIN `allow-scripts`: dentro no se ejecuta nada
            —eso es lo que de verdad importa— y a cambio el marco puede medirse.
            Con el alto fijo que tenía, el resumen semanal salía cortado y un
            correo de dos frases dejaba media pantalla en blanco. */}
        <div style={{ border: "1px solid rgb(var(--ink-rgb) / .12)", borderRadius: 14, overflow: "hidden", background: "#f5efe4" }}>
          {datos ? (
            <iframe
              title="Vista previa del correo"
              srcDoc={datos.html}
              sandbox="allow-same-origin"
              onLoad={(e) => {
                const doc = e.currentTarget.contentDocument;
                const medido = doc?.documentElement?.scrollHeight;
                // Con tope por arriba: un correo largo se desplaza dentro del
                // marco en vez de estirar el pop-up hasta perder los botones.
                if (medido) setAlto(Math.min(Math.max(medido + 2, 220), 620));
              }}
              style={{ width: "100%", height: alto, border: 0, display: "block" }}
            />
          ) : (
            <div style={{ padding: 24, fontSize: 13, color: "var(--text-faint)", textAlign: "center" }}>Cargando el correo…</div>
          )}
        </div>

        <div style={{ fontSize: 11.5, lineHeight: 1.5, color: "var(--text-faint)" }}>
          Con datos de ejemplo ({"NAC-EJEMPLO"}), pero armado por el mismo código que lo manda: si
          esto se ve bien, así se ve el de verdad.
        </div>
      </div>
    </Sheet>
  );
}


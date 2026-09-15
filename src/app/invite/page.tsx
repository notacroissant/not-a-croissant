"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { signInWithCustomToken } from "firebase/auth";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { auth } from "@/lib/firebase/client";
import { useI18n } from "@/context/I18nContext";
import { MIN_PASSWORD, ROLE_BLURB_EN, ROLE_BLURB_ES } from "@/lib/invites";
import type { MessageKey } from "@/lib/i18n";
import type { UserRole } from "@/lib/types";
import Mascot from "@/components/Mascot";
import WaxSeal from "@/components/invite/WaxSeal";
import FlourField, { type FlourHandle } from "@/components/invite/FlourField";

/** Where each role lands once they're in. */
const HOME_FOR: Record<string, string> = { admin: "/app/admin", editor: "/app/admin", driver: "/app/driver", kitchen: "/app/obrador" };

const ROLE_KEY: Record<string, MessageKey> = {
  kitchen: "invite.roleKitchen",
  admin: "invite.roleAdmin",
  editor: "invite.roleEditor",
  driver: "invite.roleDriver",
};

interface InviteInfo {
  valid: boolean;
  reason?: string;
  email?: string;
  role?: string;
  invitedByName?: string;
  invitedByEmail?: string;
}

/** sealed → the wax gives → the letter opens → (on success) they're welcomed in. */
type Phase = "sealed" | "breaking" | "open" | "welcome";

/**
 * Los tiempos de la carta, y por qué son estos.
 *
 * Medido sobre una grabación real de un iPhone: el lacre se partía en 560 ms —
 * el momento más trabajado de la página era el más corto, y se perdía. Lo que
 * se alargó es ESE, no la espera: el sello quieto es además el estado de carga,
 * así que estirarlo retrasa a todo el mundo sin dar nada a cambio.
 *
 * El techo lo pone que esto es un formulario, no una película: alguien a quien
 * acabas de contratar quiere escribir su contraseña, no ver un corto. De ahí
 * que el total se quede por debajo de los cuatro segundos.
 */
/** El lacre partiéndose con su nube de harina: el mejor plano, y ahora se ve. */
const BREAK_MS = 950;
/** A beat to land "you're in" before the panel takes over. */
const WELCOME_MS = 2000;

/** Expo-out: fast departure, long graceful settle. The whole page is timed on it. */
const EXPO = [0.16, 1, 0.3, 1] as const;

/**
 * The flaps swing wide, then fade — otherwise they'd sit edge-on forever.
 *
 * Se probó alargarlos a 1,4 s y se revirtió: mientras las solapas siguen en el
 * aire la carta se siente en tránsito, y lo que el ojo espera ya es el texto.
 * El momento que sí merecía durar más es el lacre partiéndose, y ese es aparte.
 */
const FLAP = {
  rotateX: { duration: 1.15, ease: EXPO },
  // El desvanecido se adelanta (empieza a 0,3 s, termina a 0,6 s del giro) para
  // que las solapas manila hayan salido de escena justo cuando el contenido
  // empieza a entrar (delayChildren 0,42). Así se ve el sobre abrirse y LUEGO
  // la carta, sin que el texto se pinte encima de las solapas todavía visibles.
  opacity: { duration: 0.3, delay: 0.3 },
} as const;

function InviteInner() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const reduced = !!useReducedMotion();

  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Set when the address already had an account: they sign in as usual. */
  const [existing, setExisting] = useState(false);
  const [phase, setPhase] = useState<Phase>(reduced ? "open" : "sealed");

  const flour = useRef<FlourHandle | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/invites/accept?token=${encodeURIComponent(token)}`);
      setInfo((await res.json()) as InviteInfo);
    } catch {
      setInfo({ valid: false, reason: t("invite.errNetwork") });
    }
  }, [token, t]);

  useEffect(() => {
    if (!token) {
      setInfo({ valid: false, reason: t("invite.errNoToken") });
      return;
    }
    void load();
  }, [token, load, t]);

  // La carta la abre QUIEN la recibe, con un toque en el lacre. Antes se abría
  // sola a los 1,3 s: bonito, y también un gesto que le pasa por delante a la
  // persona sin que participe. Un sobre lacrado pide que lo abras.
  //
  // No hay temporizador de reserva a propósito: la carta espera indefinidamente.
  // Eso obliga a que el sello se lea como algo que se toca, y por eso late, es
  // un <button> de verdad (teclado y lector de pantalla incluidos) y el texto de
  // debajo lo dice con todas las letras.
  const abrirCarta = useCallback(() => {
    if (!info || reduced || phase !== "sealed") return;
    setPhase("breaking");
    const box = stage.current?.getBoundingClientRect();
    if (box) flour.current?.burst(box.left + box.width / 2, box.top + box.height / 2, 54);
  }, [info, reduced, phase]);

  useEffect(() => {
    if (phase !== "breaking") return;
    const toOpen = setTimeout(() => setPhase("open"), BREAK_MS);
    return () => clearTimeout(toOpen);
  }, [phase]);

  // Desktop only: the letter leans toward the pointer, the way you'd tilt paper
  // to catch the light. Touch devices get nothing — there's no pointer to follow.
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 110, damping: 18, mass: 0.6 });
  const sy = useSpring(py, { stiffness: 110, damping: 18, mass: 0.6 });
  const tiltY = useTransform(sx, [-0.5, 0.5], [7, -7]);
  const tiltX = useTransform(sy, [-0.5, 0.5], [-6, 6]);
  const [tiltOn, setTiltOn] = useState(false);
  useEffect(() => {
    if (reduced) return;
    setTiltOn(window.matchMedia("(pointer: fine)").matches);
  }, [reduced]);
  useEffect(() => {
    if (!tiltOn || phase !== "open") return;
    const onMove = (e: PointerEvent) => {
      px.set(e.clientX / window.innerWidth - 0.5);
      py.set(e.clientY / window.innerHeight - 0.5);
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [tiltOn, phase, px, py]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name, password, locale }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("invite.errGeneric"));

      if (data.customToken) {
        await signInWithCustomToken(auth, data.customToken);
        setPhase("welcome");
        flour.current?.burst(window.innerWidth / 2, window.innerHeight * 0.45, 90);
        setTimeout(() => router.replace(HOME_FOR[data.role] ?? "/app"), reduced ? 400 : WELCOME_MS);
        return;
      }
      // The account already existed — we granted the role but never touched
      // their password, so they finish through the normal sign-in.
      setExisting(true);
      setBusy(false);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const roleLabel = info?.role ? t(ROLE_KEY[info.role] ?? "invite.roleAdmin") : "";
  const roleBlurb = (locale === "en" ? ROLE_BLURB_EN : ROLE_BLURB_ES)[(info?.role ?? "admin") as UserRole];
  // Quién invita, por su nombre. El email es la reserva para invitaciones
  // anteriores a que se guardara el nombre; en las nuevas no se enseña nunca.
  const invitedBy = info?.invitedByName || info?.invitedByEmail || "";
  const opened = phase === "open" || phase === "welcome";

  // Motion vocabulary, shared by every piece of the letter.
  const list = useMemo(
    // 60 ms entre líneas era casi a la vez: se leía como un bloque que aparece,
    // no como una carta que se va escribiendo. 95 ms deja ver el orden.
    //
    // Y arrancan a 0,12 s, con las solapas todavía apartándose: el texto asoma
    // MIENTRAS el papel se despliega, como al abrir una carta de verdad. Con el
    // retraso anterior el papel terminaba de abrirse antes de que llegara nada.
    // El contenido ESPERA a que el sobre se abra. Antes entraba a los 0,04 s de
    // abrirse la carta — es decir, mientras las solapas manila todavia estaban
    // opacas y girando (medido: el titular salia legible a los ~250 ms del giro,
    // con las solapas aun a -84 grados). El texto se pintaba encima y tapaba la
    // apertura del sobre. Con 0,5 s el titular llega cuando las solapas ya se
    // han apartado, asi que se ve PRIMERO el sobre abrirse y LUEGO la carta.
    () => ({ hidden: {}, show: { transition: { staggerChildren: 0.05, delayChildren: 0.42 } } }),
    []
  );
  const rise = useMemo(
    () =>
      reduced
        ? { hidden: { opacity: 1 }, show: { opacity: 1 } }
        : {
            // 0,66 s con 5px de desenfoque quedaba precioso quieto y lento en
            // movimiento: una línea sólo se leía cerca del final de su propia
            // animación, así que en un teléfono de verdad el titular tardaba más
            // de un segundo en poder leerse — se veía llegar palabra a palabra
            // como si costara. Menos recorrido y menos desenfoque llegan igual
            // de suave y se leen enseguida.
            hidden: { opacity: 0, y: 12, filter: "blur(3px)" },
            show: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.4, ease: EXPO } },
          },
    [reduced]
  );
  const words = useMemo(
    () => ({ hidden: {}, show: { transition: { staggerChildren: 0.04 } } }),
    []
  );

  return (
    <div className="invite-page">
      {!reduced && <FlourField handleRef={flour} />}

      {/* El anuncio para lectores de pantalla. "Sellada" dejó de significar
          "cargando" el día que la carta pasó a esperar un toque: si la
          invitación ya llegó, lo que toca anunciar es que hay algo que abrir,
          no que se sigue buscando. */}
      <p className="sr-only" role="status">
        {phase === "sealed"
          ? info
            ? t("invite.sealOpen")
            : t("invite.loading")
          : phase === "welcome"
            ? t("invite.welcome")
            : t("invite.title")}
      </p>

      <div className="invite-stage" ref={stage}>
        <AnimatePresence mode="wait">
          {phase === "welcome" ? (
            <motion.div
              key="welcome"
              className="invite-welcome"
              initial={reduced ? false : { opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, ease: EXPO }}
            >
              <motion.div
                initial={reduced ? false : { scale: 0.3, rotate: -14, opacity: 0 }}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={{ type: "spring", stiffness: 190, damping: 12, mass: 0.8 }}
                style={{ display: "inline-block" }}
              >
                <Mascot size={104} />
              </motion.div>
              <motion.div
                className="display invite-welcome-title"
                initial={reduced ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: EXPO, delay: 0.16 }}
              >
                {t("invite.welcome")}
              </motion.div>
              <motion.div
                className="serif-italic invite-welcome-sub"
                initial={reduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: EXPO, delay: 0.28 }}
              >
                {t("invite.welcomeSub")}
              </motion.div>
            </motion.div>
          ) : (
            <motion.div
              key="letter"
              className="invite-letter"
              exit={reduced ? undefined : { opacity: 0, scale: 0.95, y: -18, transition: { duration: 0.45, ease: EXPO } }}
              style={tiltOn ? { rotateX: tiltX, rotateY: tiltY } : undefined}
            >
              {/* The invitation itself, revealed as the flaps swing away. */}
              <motion.div
                className="invite-card"
                variants={list}
                initial={reduced ? "show" : "hidden"}
                animate={opened ? "show" : "hidden"}
                transition={{ duration: 0.8, ease: EXPO }}
                style={
                  reduced
                    ? undefined
                    : {
                        // visibility (not just opacity) so the fields under a
                        // shut letter can't be reached by Tab either.
                        //
                        // Y SÓLO visibility. Antes esto llevaba encima un fundido
                        // propio (`opacity 0→1` en .5s con .12s de retraso), y
                        // medido daba 610 ms de carta abierta y en blanco: las
                        // solapas ya se habían apartado y el papel seguía
                        // transparente. Peor todavía, ese fundido del contenedor
                        // tapaba la entrada escalonada de las líneas — se veía un
                        // bloque apareciendo, no una carta escribiéndose. Quien
                        // hace el reveal son los hijos, y ahora se les ve hacerlo.
                        visibility: opened ? "visible" : "hidden",
                      }
                }
              >
                {existing ? (
                  <>
                    <motion.div variants={rise} className="display invite-h1">
                      {t("invite.readyTitle")}
                    </motion.div>
                    <motion.div variants={rise} className="invite-muted">
                      {t("invite.readyBody", { role: roleLabel })}
                    </motion.div>
                    <motion.div variants={rise}>
                      <Link href="/login" className="btn btn-primary invite-cta">
                        {t("invite.goSignIn")}
                      </Link>
                    </motion.div>
                  </>
                ) : !info?.valid ? (
                  <>
                    <motion.div variants={rise} className="display invite-h1">
                      {t("invite.invalidTitle")}
                    </motion.div>
                    <motion.div variants={rise} className="invite-muted">
                      {info?.reason}
                    </motion.div>
                    <motion.div variants={rise}>
                      <Link href="/" className="btn invite-cta invite-cta-ghost">
                        {t("invite.backHome")}
                      </Link>
                    </motion.div>
                  </>
                ) : (
                  <>
                    <motion.div variants={rise} className="invite-eyebrow">
                      {t("invite.eyebrow")}
                    </motion.div>

                    {/* The headline arrives a word at a time, like it's being written. */}
                    <motion.h1 className="display invite-h1" variants={words}>
                      {t("invite.title")
                        .split(" ")
                        .map((w, i) => (
                          <motion.span key={`${w}-${i}`} variants={rise} className="invite-word">
                            {w}
                          </motion.span>
                        ))}
                    </motion.h1>

                    <motion.div variants={rise} className="invite-muted">
                      {invitedBy ? t("invite.subtitle", { by: invitedBy }) : t("invite.subtitleNoBy")}
                    </motion.div>

                    {/* The same role card as the invitation email, from the same
                        copy — what you were promised is what the screen says. */}
                    <motion.div variants={rise} className="invite-role">
                      <motion.span
                        className="invite-role-rule"
                        initial={reduced ? false : { scaleY: 0 }}
                        animate={opened ? { scaleY: 1 } : { scaleY: 0 }}
                        transition={{ duration: 0.7, ease: EXPO, delay: 0.5 }}
                      />
                      <span>
                        <span className="invite-role-label">{t("invite.yourRole")}</span>
                        <span className="invite-role-name">{roleLabel}</span>
                        <span className="invite-role-blurb">{roleBlurb}</span>
                      </span>
                    </motion.div>

                    <motion.div variants={rise} className="invite-email">
                      {info.email}
                    </motion.div>

                    <motion.form onSubmit={submit} variants={rise} className="invite-form">
                      <input
                        className="field"
                        type="text"
                        placeholder={t("invite.namePlaceholder")}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                      <input
                        className="field"
                        type="password"
                        placeholder={t("invite.passwordPlaceholder", { n: MIN_PASSWORD })}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        minLength={MIN_PASSWORD}
                        required
                      />
                      {error && <div className="invite-error">{error}</div>}
                      <button type="submit" className="btn btn-primary invite-cta" disabled={busy}>
                        {busy ? "…" : t("invite.submit")}
                      </button>
                    </motion.form>

                    <motion.div variants={rise} className="invite-footnote">
                      {t("invite.footnote")}
                    </motion.div>

                    {/* The line the whole business is built on — it belongs here. */}
                    <motion.div variants={rise} className="serif-italic invite-tagline">
                      {t("invite.tagline")}
                    </motion.div>
                  </>
                )}
              </motion.div>

              {/* The closed letter: two flaps meeting under the seal. They swing
                  outward along the very seam the wax just gave way on. */}
              {!reduced && (
                <div className="invite-flaps" aria-hidden>
                  <motion.div
                    className="invite-flap invite-flap-top"
                    initial={false}
                    animate={{ rotateX: opened ? -108 : 0, opacity: opened ? 0 : 1 }}
                    transition={FLAP}
                  >
                    <div className="invite-flap-inner invite-flap-inner-top" />
                    <div className="invite-flap-back" />
                  </motion.div>
                  <motion.div
                    className="invite-flap invite-flap-bottom"
                    initial={false}
                    animate={{ rotateX: opened ? 108 : 0, opacity: opened ? 0 : 1 }}
                    transition={FLAP}
                  >
                    <div className="invite-flap-inner invite-flap-inner-bottom" />
                    <div className="invite-flap-back" />
                  </motion.div>
                </div>
              )}

              {/* The wax sits on the seam until it breaks. */}
              <AnimatePresence>
                {!reduced && phase !== "open" && (
                  <motion.div
                    key="seal"
                    className="invite-seal-slot"
                    exit={{ opacity: 0, transition: { duration: 0.3 } }}
                  >
                    {/* Un <button> de verdad, no un div con onClick: esto es lo
                        único que abre la carta, así que tiene que funcionar con
                        el teclado y anunciarse en un lector de pantalla. */}
                    <button
                      type="button"
                      className="invite-seal-btn"
                      onClick={abrirCarta}
                      disabled={phase !== "sealed" || !info}
                      aria-label={t("invite.sealAria")}
                    >
                      <WaxSeal broken={phase === "breaking"} reduced={reduced} />
                    </button>
                    <motion.p
                      className="serif-italic invite-seal-line"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: phase === "sealed" ? 1 : 0 }}
                      // Slow to arrive, quick to leave: once the wax gives, the
                      // line has no business still sitting there.
                      transition={
                        phase === "sealed" ? { duration: 0.7, delay: 0.5 } : { duration: 0.18 }
                      }
                    >
                      {/* Mientras se busca la invitación no se puede abrir nada,
                          así que hasta entonces la línea no promete un toque. */}
                      {info ? t("invite.sealOpen") : t("invite.sealLine")}
                    </motion.p>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense fallback={null}>
      <InviteInner />
    </Suspense>
  );
}

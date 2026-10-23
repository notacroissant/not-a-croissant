"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";
import { lockDocumentScroll } from "@/lib/browserScrollLock";

/**
 * El pop-up de la casa. El primero del proyecto, así que se hace una vez y bien.
 *
 * En el teléfono ocupa la pantalla entera y sube desde abajo, que es lo que
 * "pop out" significa en un móvil: la tarjeta centrada de escritorio, en 390px
 * de ancho, es una ventanita con dos dedos de margen inútil a los lados. En
 * pantalla grande sí es una tarjeta centrada.
 *
 * Lo que hace de verdad, y por lo que no basta con un div con position fixed:
 *
 *  - **Cierra con Esc, con el fondo y con la ✕.** Las tres, porque cada persona
 *    prueba una distinta y quedarse encerrado en un formulario asusta.
 *  - **Atrapa el foco.** Sin esto, el tabulador se escapa a los botones de
 *    detrás: quien navega con teclado acaba pulsando "Cancelar pedido" creyendo
 *    que sigue dentro del pop-up.
 *  - **Bloquea el scroll de detrás.** Si no, al llegar al final del pop-up la
 *    página de atrás empieza a moverse sola y se pierde el sitio.
 *  - **Devuelve el foco** a lo que lo abrió al cerrarse.
 *  - Va por un portal al <body>: dentro de la tarjeta del pedido heredaría su
 *    recorte y su apilado, y saldría cortado.
 *
 * Sin librerías: es esto.
 */

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

export default function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 520,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  /** Barra fija abajo (los botones de acción), siempre a la vista. */
  footer?: ReactNode;
  maxWidth?: number;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const scrollBody = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<{ height: number; top: number } | null>(null);
  const devolverFoco = useRef<HTMLElement | null>(null);
  /**
   * `onClose` guardado aparte, y esto NO es un detalle de estilo.
   *
   * Quien abre un Sheet le pasa casi siempre `onClose={() => setOpen(false)}`,
   * una función recién hecha en cada pintada. Si el efecto de abajo dependiera
   * de ella, cada tecla que escribe alguien dentro del pop-up cambiaría el
   * estado del formulario, repintaría, daría un `onClose` nuevo, y el efecto se
   * desmontaría y volvería a montar: al limpiar devuelve el foco a lo que abrió
   * el pop-up, y al volver a entrar se lo lleva al panel. O sea que el campo
   * perdía el foco en cada letra y en un teléfono se cerraba el teclado.
   *
   * Con la función en un ref, el efecto sólo depende de `open`, que es lo único
   * que de verdad lo hace empezar y terminar.
   */
  const cerrar = useRef(onClose);
  useEffect(() => {
    cerrar.current = onClose;
  });
  const titleId = useId();
  // El portal sólo existe después de montar.
  //
  // Antes se decidía con `typeof document === "undefined"`, que es una rama
  // servidor/cliente: el servidor pintaba nada y el navegador pintaba el
  // pop-up, y React se quejaba de que el HTML no coincidía. No se veía porque
  // en la aplicación este componente aparece al tocar un botón, o sea siempre
  // después de montar — pero con que alguna vez naciera abierto, React tiraría
  // el árbol entero y lo volvería a pintar.
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);

  useEffect(() => {
    if (!open) return;
    devolverFoco.current = document.activeElement as HTMLElement | null;

    // El scroll de detrás, quieto.
    const unlock = lockDocumentScroll();

    const visual = window.visualViewport;
    let frame = 0;
    const update = () => {
      setViewport({ height: visual?.height || window.innerHeight, top: visual?.offsetTop || 0 });
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const active = document.activeElement as HTMLElement | null, body = scrollBody.current;
        if (!active || !body?.contains(active) || !active.matches("input,textarea,select")) return;
        const field = active.getBoundingClientRect(), bounds = body.getBoundingClientRect();
        if (field.bottom > bounds.bottom - 12) body.scrollTop += field.bottom - bounds.bottom + 12;
        else if (field.top < bounds.top + 12) body.scrollTop -= bounds.top - field.top + 12;
      });
    };
    update();
    visual?.addEventListener("resize", update);
    visual?.addEventListener("scroll", update);
    window.addEventListener("resize", update);

    // El primer campo, enfocado — pero el panel primero, para que quien usa
    // lector de pantalla oiga el título antes que el contenido.
    const t = setTimeout(() => panel.current?.focus({ preventScroll: true }), 0);

    function onKey(e: KeyboardEvent) {
      // Native confirmation dialogs own Escape and focus while above this sheet.
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        cerrar.current();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const focos = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
      if (focos.length === 0) {
        e.preventDefault();
        panel.current.focus();
        return;
      }
      const primero = focos[0];
      const ultimo = focos[focos.length - 1];
      const activo = document.activeElement;
      // El ciclo se cierra a mano: el navegador, por su cuenta, sigue hasta la
      // barra de direcciones y de ahí a la página de atrás.
      if (e.shiftKey && (activo === primero || activo === panel.current)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && activo === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    }

    document.addEventListener("keydown", onKey, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey, true);
      visual?.removeEventListener("resize", update);
      visual?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      cancelAnimationFrame(frame);
      unlock();
      if (devolverFoco.current?.isConnected) devolverFoco.current.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open || !montado) return null;

  return createPortal(
    <div
      onMouseDown={(e) => {
        // mousedown y no click: si el gesto EMPEZÓ dentro (arrastrando para
        // seleccionar un texto) y terminó fuera, un onClick en el fondo
        // cerraría el pop-up y se perdería lo escrito.
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        top: viewport?.top ?? 0,
        bottom: "auto",
        height: viewport?.height ?? "100dvh",
        zIndex: 1000,
        background: "rgb(var(--ink-rgb) / .45)",
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
        padding: 0,
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="sheet-panel"
        style={{
          background: "var(--brand-paper)",
          width: "100%",
          maxWidth,
          maxHeight: "100%",
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          outline: "none",
          boxShadow: "0 -8px 40px rgb(var(--ink-rgb) / .25)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 12,
            padding: "16px 18px 12px",
            borderBottom: "1px solid rgb(var(--ink-rgb) / .1)",
            flex: "none",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h2 id={titleId} style={{ margin: 0, fontSize: 19, fontWeight: 700, color: "var(--ink)" }}>
              {title}
            </h2>
            {subtitle && (
              <div style={{ fontSize: 12.5, color: "var(--text-faint)", marginTop: 3 }}>{subtitle}</div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            style={{
              background: "none",
              border: 0,
              padding: 10,
              minWidth: 44,
              minHeight: 44,
              margin: -6,
              cursor: "pointer",
              color: "var(--text-faint)",
              flex: "none",
              lineHeight: 0,
            }}
          >
            <Icon name="x" size={20} />
          </button>
        </div>

        {/* El relleno de abajo no es decorativo: sin él, la última línea del
            contenido quedaba pegada al borde de la barra inferior y se cortaba
            a media altura, que en un teléfono se lee como una pantalla rota y
            no como "hay más abajo". El degradado del pie hace la otra mitad. */}
        <div ref={scrollBody} style={{ overflowY: "auto", overscrollBehavior: "contain", minHeight: 0, padding: "14px 18px 26px", flex: 1, WebkitOverflowScrolling: "touch" }}>
          {children}
        </div>

        {footer && (
          <div
            className="sheet-foot"
            style={{
              flex: "none",
              padding: "12px 18px calc(12px + env(safe-area-inset-bottom))",
              borderTop: "1px solid rgb(var(--ink-rgb) / .1)",
              background: "var(--brand-paper)",
            }}
          >
            {footer}
          </div>
        )}
      </div>

    </div>,
    document.body
  );
}


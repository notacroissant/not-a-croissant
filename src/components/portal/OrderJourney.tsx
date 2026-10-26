"use client";

import { useEffect, useRef, useState } from "react";
import { awaitingCoordination } from "@/lib/orderState";
import Mascot from "@/components/Mascot";
import { customerSteps, progressPercent, statusNote } from "@/lib/catalog";
import { useI18n } from "@/context/I18nContext";
import type { Locale } from "@/lib/i18n";
import Icon, { IconLabel, type IconName } from "@/components/ui/Icon";
import type { Fulfillment, Order, OrderStatus } from "@/lib/types";

/**
 * Immersive, live order tracker — the "wow" moment. Replaces the flat progress
 * bar in the customer's order card with a track the brand mascot walks along as
 * the obrador advances the order (in real time via the page's onSnapshot).
 *
 * Reuses the existing state helpers (customerSteps / progressPercent /
 * statusNote) so the stage logic stays single-sourced; this file only adds the
 * craft narrative + motion layer. All client-side, no backend.
 */

/**
 * A little artisan detail per stage (above the track): one icon, one short line.
 *
 * El icono es del juego de la marca y no un emoji: esto lo mira el cliente
 * mientras espera su pedido, y un emoji lo dibuja el sistema operativo de cada
 * teléfono — la misma pantalla se vería de tres formas distintas. Los nombres
 * viven aparte del idioma porque el dibujo es el mismo en los dos.
 */
const STAGE_ICON: Record<OrderStatus, IconName> = {
  0: "note",
  1: "flame",
  2: "medialuna",
  3: "truck",
  4: "sparkle",
};

const STAGE_COPY: Record<Locale, Record<OrderStatus, { line: string }>> = {
  es: {
    0: { line: "Pedido recibido" },
    1: { line: "Preparando tu pedido en el obrador" },
    2: { line: "Recién salidas del horno" },
    3: { line: "En camino, rumbo a tu puerta" },
    4: { line: "¡Que las disfrutes!" },
  },
  en: {
    0: { line: "Order received" },
    1: { line: "Preparing your order at the bakery" },
    2: { line: "Fresh out of the oven" },
    3: { line: "On the way to your door" },
    4: { line: "Enjoy every bite!" },
  },
};

export default function OrderJourney({ order: o }: { order: Order }) {
  const { locale, t } = useI18n();
  const fulfillment = o.fulfillment as Fulfillment;
  const steps = customerSteps(fulfillment, locale);
  const pct = progressPercent(o.status, fulfillment);
  const note = statusNote(o.status, fulfillment, o.paymentStatus === "paid", locale);
  const stage = STAGE_COPY[locale][o.status] ?? STAGE_COPY[locale][0];
  const stageIcon = STAGE_ICON[o.status] ?? STAGE_ICON[0];

  // One-time celebration burst when the order first reaches "Listo" (status 2)
  // during this session — derived by comparing against the previous status.
  const prev = useRef<OrderStatus | null>(null);
  const [pop, setPop] = useState(false);
  useEffect(() => {
    if (prev.current != null && prev.current < 2 && o.status >= 2 && o.status < 4) {
      setPop(true);
      const t = setTimeout(() => setPop(false), 1500);
      prev.current = o.status;
      return () => clearTimeout(t);
    }
    prev.current = o.status;
  }, [o.status]);

  if (o.status === 0 && awaitingCoordination(o)) return <div role="status" style={{ marginTop: 8, lineHeight: 1.6 }}>
    <IconLabel name="calendar" size={16}>{t("orders.coordinationTitle")}</IconLabel>
    <p style={{ fontSize: 13, margin: "6px 0", opacity: .85 }}>{t("orders.coordinationBody")}</p>
  </div>;

  const gold = "var(--gold)";
  const dim = "rgb(var(--cream-rgb) / .45)";
  const baking = o.status === 1;

  return (
    <div style={{ marginTop: 4 }}>
      {/* Craft micro-copy for the current stage */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
        <span style={{ color: "var(--gold)", display: "inline-flex" }}><Icon name={stageIcon} size={16} /></span>
        <span className="serif-italic" style={{ fontSize: 13.5, color: "var(--gold)" }}>
          {stage.line}
        </span>
        {pop && (
          <span className="nac-pop" style={{ marginLeft: "auto", fontSize: 12.5, fontWeight: 700, color: "var(--gold)" }}>
            <IconLabel name="medialuna" size={13} gap={4}>{locale === "en" ? "Ready!" : "¡Lista!"}</IconLabel>
          </span>
        )}
      </div>

      {/* The track the mascot walks along */}
      <div style={{ position: "relative", height: 34 }}>
        {/* Rail */}
        <div style={{ position: "absolute", left: 5, right: 5, top: 24, height: 4, background: "rgb(var(--cream-rgb) / .18)", borderRadius: 99 }} />
        {/* Filled portion up to current progress */}
        <div
          style={{
            position: "absolute",
            left: 5,
            top: 24,
            height: 4,
            width: `calc((100% - 10px) * ${pct / 100})`,
            background: "var(--gold)",
            borderRadius: 99,
            transition: "width .6s cubic-bezier(.4,0,.2,1)",
          }}
        />
        {/* Step nodes */}
        {steps.map((s, i) => {
          const reached = o.status >= s.status;
          const current = i === currentIndex(steps, o.status);
          const left = steps.length > 1 ? (i / (steps.length - 1)) * 100 : 0;
          return (
            <div
              key={s.status}
              className={current && !reachedFinal(o.status) ? "nac-pulse-ring" : undefined}
              style={{
                position: "absolute",
                top: 20,
                left: `calc(${left}% )`,
                transform: "translateX(-50%)",
                width: 12,
                height: 12,
                borderRadius: "50%",
                background: reached ? gold : "rgb(var(--cream-rgb) / .25)",
                border: reached ? "none" : "1px solid rgb(var(--cream-rgb) / .35)",
                transition: "background .4s ease",
              }}
            />
          );
        })}
        {/* The mascot, walking to the current progress point */}
        <div
          style={{
            position: "absolute",
            top: -4,
            left: `calc(5px + (100% - 10px) * ${pct / 100})`,
            transform: "translateX(-50%)",
            transition: "left .6s cubic-bezier(.4,0,.2,1)",
          }}
        >
          <span className={reachedFinal(o.status) ? undefined : "nac-walk"} style={{ display: "block" }}>
            <span className={baking ? "nac-steam" : undefined} style={{ display: "block" }}>
              <Mascot size={26} />
            </span>
          </span>
        </div>
      </div>

      {/* Step labels */}
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, fontWeight: 700, marginTop: 6 }}>
        {steps.map((s) => (
          <span key={s.status} style={{ color: o.status >= s.status ? gold : dim }}>
            {s.label}
          </span>
        ))}
      </div>

      {/* Editorial status note (existing copy) */}
      {note && (
        <div className="serif-italic" style={{ fontSize: 13.5, color: "var(--gold)", marginTop: 12 }}>
          {note}
        </div>
      )}
    </div>
  );
}

/** Index of the current step = highest step whose status has been reached. */
function currentIndex(steps: { status: OrderStatus }[], status: OrderStatus): number {
  let idx = 0;
  steps.forEach((s, i) => {
    if (status >= s.status) idx = i;
  });
  return idx;
}

function reachedFinal(status: OrderStatus): boolean {
  return status >= 4;
}

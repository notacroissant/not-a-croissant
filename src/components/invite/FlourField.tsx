"use client";

import { useEffect, useRef } from "react";

/**
 * Flour in the morning light: a canvas of slow golden motes drifting up behind
 * the invitation, plus one-shot bursts when the seal cracks and when the person
 * is welcomed in.
 *
 * Canvas rather than DOM nodes because ambient motes animate every frame
 * forever — 60 elements with their own CSS animations would keep the compositor
 * busy on a phone for the whole time the page is open.
 *
 * Never mounted when the visitor asked for reduced motion (the caller decides),
 * and it pauses itself whenever the tab is hidden.
 */

export interface FlourHandle {
  /** Throw motes outward from a point in viewport coordinates. */
  burst: (x: number, y: number, count?: number) => void;
}

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  /** Seconds lived / total, only used by burst motes. Ambient motes recycle. */
  age: number;
  life: number;
  ambient: boolean;
  /** Sideways sway, so nothing falls in a straight boring line. */
  phase: number;
  sway: number;
  alpha: number;
  tint: number;
}

/** Warm palette pulled from the brand tokens: gold, cream, pale crust. */
const TINTS = ["224,163,116", "246,221,190", "241,228,211", "212,140,92"];

const AMBIENT_DESKTOP = 46;
const AMBIENT_MOBILE = 26;

export default function FlourField({ handleRef }: { handleRef?: React.RefObject<FlourHandle | null> }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const motesRef = useRef<Mote[]>([]);
  const sizeRef = useRef({ w: 0, h: 0 });

  // Expose burst() imperatively: the parent fires it at a moment in the
  // choreography, which isn't a piece of state worth re-rendering for.
  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      burst(x, y, count = 42) {
        for (let i = 0; i < count; i++) {
          // Even angular spread with jitter, so the burst reads as a puff of
          // flour rather than a firework with visible spokes.
          const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
          const speed = 60 + Math.random() * 210;
          motesRef.current.push({
            x,
            y,
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed - 40,
            r: 1 + Math.random() * 2.6,
            age: 0,
            life: 1.1 + Math.random() * 1.5,
            ambient: false,
            phase: Math.random() * Math.PI * 2,
            sway: 6 + Math.random() * 16,
            alpha: 0.5 + Math.random() * 0.5,
            tint: Math.floor(Math.random() * TINTS.length),
          });
        }
      },
    };
    return () => {
      if (handleRef) handleRef.current = null;
    };
  }, [handleRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let last = 0;
    let running = true;

    const spawnAmbient = (w: number, h: number, atBottom: boolean): Mote => ({
      x: Math.random() * w,
      y: atBottom ? h + Math.random() * 40 : Math.random() * h,
      vx: 0,
      vy: -(6 + Math.random() * 16),
      r: 0.8 + Math.random() * 2.1,
      age: 0,
      life: Infinity,
      ambient: true,
      phase: Math.random() * Math.PI * 2,
      sway: 5 + Math.random() * 14,
      alpha: 0.18 + Math.random() * 0.4,
      tint: Math.floor(Math.random() * TINTS.length),
    });

    const resize = () => {
      // Cap the backing store at 2× — a 3× phone gains nothing visible here and
      // pays for every pixel on every frame.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      sizeRef.current = { w, h };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const want = w < 640 ? AMBIENT_MOBILE : AMBIENT_DESKTOP;
      const ambient = motesRef.current.filter((m) => m.ambient);
      if (ambient.length < want) {
        for (let i = ambient.length; i < want; i++) motesRef.current.push(spawnAmbient(w, h, false));
      }
    };
    resize();

    const frame = (t: number) => {
      if (!running) return;
      // Clamp dt so returning to a backgrounded tab doesn't teleport everything.
      const dt = last ? Math.min((t - last) / 1000, 0.05) : 0.016;
      last = t;
      const { w, h } = sizeRef.current;
      ctx.clearRect(0, 0, w, h);

      const motes = motesRef.current;
      for (let i = motes.length - 1; i >= 0; i--) {
        const m = motes[i];
        m.age += dt;
        m.phase += dt * 1.4;

        if (m.ambient) {
          m.y += m.vy * dt;
          m.x += Math.sin(m.phase) * m.sway * dt;
          if (m.y < -20) {
            motes[i] = spawnAmbient(w, h, true);
            continue;
          }
        } else {
          // Air drag + a light gravity: flour hangs, then settles.
          m.vx *= 1 - 1.9 * dt;
          m.vy = m.vy * (1 - 1.9 * dt) + 52 * dt;
          m.x += (m.vx + Math.sin(m.phase) * m.sway) * dt;
          m.y += m.vy * dt;
          if (m.age >= m.life) {
            motes.splice(i, 1);
            continue;
          }
        }

        const fade = m.ambient
          ? // Ambient motes fade in at the bottom and out at the top so they
            // never pop in or out at the edges of the screen.
            Math.min(1, Math.min(m.y / (h * 0.18), (h - m.y) / (h * 0.12)))
          : 1 - m.age / m.life;
        const a = Math.max(0, m.alpha * fade);
        if (a <= 0.005) continue;

        const tint = TINTS[m.tint];
        // Two stacked discs fake a soft glow far cheaper than shadowBlur.
        ctx.fillStyle = `rgba(${tint},${a * 0.22})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r * 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(${tint},${a})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    // Stop burning frames (and battery) while nobody is looking.
    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!running) {
        running = true;
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };

    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="invite-flour" />;
}

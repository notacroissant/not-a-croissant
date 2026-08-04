"use client";

import { useEffect, useRef, useState } from "react";
import { fmtCents } from "@/lib/money";

/**
 * Numbers that move instead of blinking.
 *
 * Both of these are plain React + CSS on purpose. The shop is the most-visited
 * screen in the app, and neither effect is worth an animation library: the
 * count-up is a twenty-line tween, and the roll is a keyframe the caller
 * re-triggers with a `key`.
 */

const COUNT_MS = 380;
/** Fast at first, settling at the end — the same feel as --ease-out. */
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A price that counts to its new value. Used wherever the total can change
 * under the customer — adding to the cart, a coupon landing, switching to
 * delivery — so the amount reads as *moving* rather than as a different number
 * having replaced it.
 *
 * Renders the exact value on the first paint, so the server markup and the
 * hydrated markup agree.
 */
export default function AnimatedCents({ cents }: { cents: number }) {
  const [shown, setShown] = useState(cents);
  // What is actually on screen right now. Interrupting a tween has to resume
  // from here, not from where the last one started, or the number jumps back.
  const shownRef = useRef(cents);
  const raf = useRef(0);

  useEffect(() => {
    const start = shownRef.current;
    if (start === cents) return;
    if (prefersReducedMotion()) {
      shownRef.current = cents;
      setShown(cents);
      return;
    }
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / COUNT_MS);
      const v = Math.round(start + (cents - start) * easeOut(p));
      shownRef.current = v;
      setShown(v);
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [cents]);

  return <>{fmtCents(shown)}</>;
}

/**
 * A quantity that arrives from the direction it moved: up when you added, down
 * when you took away. The `key` is what replays the keyframe — same value, same
 * element, no animation.
 */
export function RollingNumber({ value, text }: { value: number; text?: string }) {
  const prev = useRef(value);
  // Read before the effect writes it, so this render still sees the old value.
  const down = value < prev.current;
  useEffect(() => {
    prev.current = value;
  }, [value]);

  return (
    <span
      key={value}
      className="nac-roll"
      style={{ "--nac-roll-from": down ? "-7px" : "7px" } as React.CSSProperties}
    >
      {text ?? value}
    </span>
  );
}

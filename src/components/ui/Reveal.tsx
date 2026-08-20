"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Landing-page motion that does NOT drag the page into the client.
 *
 * `/` is a server component and has to stay one (getSiteMedia is server-only),
 * so these are wrappers: the children are still rendered on the server and
 * arrive here as an already-built tree. Only the wrapper is client code.
 *
 * The rule that shapes all of it: **content is visible unless we can prove
 * nobody is looking at it.** Hiding first and revealing with JS is how a
 * marketing page ends up blank when a script fails, an observer never fires, or
 * someone is reading with JS off. So the markup renders visible, and the only
 * thing that ever gets hidden is an element that is currently below the fold —
 * which by definition nobody can see it happen to.
 */

/** useLayoutEffect, minus the "does nothing on the server" warning. */
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function reduced(): boolean {
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Everything below this much of the viewport counts as "not being looked at". */
const FOLD = 0.92;

type State = "off" | "hidden" | "in";

/**
 * Hides itself only if it starts off-screen, then fades up when it scrolls into
 * view. Once. `as` lets a section stay a <section> so the anchors keep working.
 */
export default function Reveal({
  children,
  className = "",
  style,
  id,
  as: Tag = "div",
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  id?: string;
  as?: "div" | "section" | "footer";
  delay?: number;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [state, setState] = useState<State>("off");

  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el || reduced() || typeof IntersectionObserver === "undefined") return;
    // Already on screen (or partly): leave it exactly as the server drew it.
    if (el.getBoundingClientRect().top < window.innerHeight * FOLD) return;
    setState("hidden");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("in");
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.02 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const cls = ["nac-reveal", state === "hidden" && "is-hidden", state === "in" && "is-in", className]
    .filter(Boolean)
    .join(" ");

  return (
    <Tag
      ref={ref as React.Ref<never>}
      id={id}
      className={cls}
      style={delay ? ({ ...style, transitionDelay: `${delay}ms` } as React.CSSProperties) : style}
    >
      {children}
    </Tag>
  );
}

/**
 * Same idea, but the children arrive one after the other. Each child is wrapped
 * so it can carry its own delay; the wrapper becomes the grid/flex item, which
 * is why `className` goes on the container — pass the layout class here.
 */
export function Stagger({
  children,
  className = "",
  style,
  id,
  step = 70,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  id?: string;
  /** ms between one child and the next. */
  step?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<State>("off");

  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el || reduced() || typeof IntersectionObserver === "undefined") return;
    if (el.getBoundingClientRect().top < window.innerHeight * FOLD) return;
    setState("hidden");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("in");
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.02 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const kids = Array.isArray(children) ? children : [children];
  const cls = ["nac-stagger", state === "hidden" && "is-hidden", state === "in" && "is-in", className]
    .filter(Boolean)
    .join(" ");

  return (
    <div ref={ref} id={id} className={cls} style={style}>
      {kids.map((child, i) => (
        <div key={i} className="nac-stagger-item" style={{ "--d": `${i * step}ms` } as React.CSSProperties}>
          {child}
        </div>
      ))}
    </div>
  );
}

/**
 * A number that climbs to its value when it reaches the screen. The suffix is
 * separate so "72h" and "100%" don't get counted as text.
 *
 * Renders the final value on the server, so a crawler — and anyone without JS
 * — reads the real figure, not a zero.
 */
export function CountUp({
  value,
  suffix = "",
  ms = 900,
  still = false,
}: {
  value: number;
  suffix?: string;
  ms?: number;
  /**
   * Sale ya en su valor final, sin contar.
   *
   * Para las cifras que SON la afirmación. El "100% de cero" se anima desde el
   * 0 y por el camino la página llega a decir "59% de cero" — lo contrario de
   * lo que promete. Dura medio segundo, pero medio segundo alcanza para una
   * captura. Un número que hay que creerse no se estrena diciendo otra cosa.
   */
  still?: boolean;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [shown, setShown] = useState(value);

  useIsoLayoutEffect(() => {
    const el = ref.current;
    // Counting to zero is not a count. Leave it alone — it's the punchline.
    if (!el || still || value === 0 || reduced() || typeof IntersectionObserver === "undefined") return;
    if (el.getBoundingClientRect().top < window.innerHeight * FOLD) return;
    setShown(0);
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const t0 = performance.now();
        const tick = (now: number) => {
          const p = Math.min(1, (now - t0) / ms);
          setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.4 }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value, ms, still]);

  return (
    <span ref={ref}>
      {shown}
      {suffix}
    </span>
  );
}

/**
 * Marks the nav link of whatever section you're reading. Renders nothing: it
 * finds the links that are already in the server-rendered nav and the sections
 * they point at, so the markup doesn't have to change to gain this.
 */
export function ScrollSpy() {
  useEffect(() => {
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('nav a.nav-link[href^="#"]'));
    const pairs = links
      .map((a) => ({ a, section: document.querySelector(a.getAttribute("href") || "") }))
      .filter((p): p is { a: HTMLAnchorElement; section: Element } => !!p.section);
    if (!pairs.length || typeof IntersectionObserver === "undefined") return;

    // Track what's on screen and light the topmost one, so scrolling past a
    // boundary doesn't leave two links lit or none.
    const visible = new Set<Element>();
    const paint = () => {
      const current = pairs.find((p) => visible.has(p.section));
      for (const p of pairs) p.a.classList.toggle("is-current", p === current);
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target);
          else visible.delete(e.target);
        }
        paint();
      },
      // Only the band under the sticky nav counts as "where you are".
      { rootMargin: "-15% 0px -60% 0px" }
    );
    for (const p of pairs) io.observe(p.section);
    return () => io.disconnect();
  }, []);
  return null;
}

/**
 * A headline that arrives word by word. Above the fold, so it animates on mount
 * rather than on scroll — and the words are real text, not spans of letters, so
 * it still reads as one sentence to a screen reader and to Google.
 */
export function Words({
  text,
  className,
  style,
  from = 0,
}: {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  /** Word index to start counting the delay from, so a second line continues the first. */
  from?: number;
}) {
  const words = text.split(" ");
  return (
    <span className={className} style={style}>
      {words.map((w, i) => (
        // The separating space MUST live outside the span: trailing whitespace
        // inside an inline-block is collapsed away, and the headline came out
        // reading "NOESUN CROISSANT".
        <Fragment key={i}>
          <span className="nac-word" style={{ "--d": `${(from + i) * 85}ms` } as React.CSSProperties}>
            {w}
          </span>
          {i < words.length - 1 ? " " : null}
        </Fragment>
      ))}
    </span>
  );
}

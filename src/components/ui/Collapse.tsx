"use client";

/**
 * A block that opens and closes at the height of its own content — no
 * measuring, no animation library, and it animates on the way OUT too, which is
 * the half that makes the screen stop jumping.
 *
 * The trick is a one-row grid going 0fr → 1fr: that IS animatable, where
 * `height: auto` is not. The cost is that the content stays in the tree while
 * closed, so don't use this around anything expensive to mount (the delivery
 * block loads a map on demand — it stays conditional on purpose).
 *
 * `gap` is the gap of the flex/grid column this sits in: a zero-height box
 * still collects its parent's gap on both sides, so the CSS cancels it out.
 */
export default function Collapse({
  open,
  gap = 0,
  children,
}: {
  open: boolean;
  gap?: number;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`nac-collapse${open ? " is-open" : ""}`}
      style={{ flex: "none", "--nac-gap": `${gap}px` } as React.CSSProperties}
      aria-hidden={!open}
      inert={!open}
    >
      <div>{children}</div>
    </div>
  );
}


import type { ReactNode } from "react";

export type ChipTone = "amber" | "green" | "blue" | "gray" | "terracotta";

// On light surfaces (cream/white cards).
const LIGHT: Record<ChipTone, [string, string]> = {
  amber: ["var(--amber-bg)", "var(--amber-fg)"],
  green: ["var(--green-bg)", "var(--green-fg)"],
  blue: ["var(--blue-bg)", "var(--blue-fg)"],
  gray: ["rgb(var(--ink-rgb) / .07)", "rgb(var(--ink-rgb) / .6)"],
  terracotta: ["rgb(var(--accent-rgb) / .12)", "var(--terracotta)"],
};

// On the dark (ink) order cards.
const DARK: Record<ChipTone, [string, string]> = {
  amber: ["rgba(214,167,74,.22)", "var(--gold)"],
  green: ["rgba(126,208,143,.20)", "#8FE0A0"],
  blue: ["rgba(140,175,230,.20)", "#B9D0F5"],
  gray: ["rgb(var(--cream-rgb) / .12)", "rgb(var(--cream-rgb) / .7)"],
  terracotta: ["rgba(224,163,116,.22)", "var(--gold)"],
};

/** Small status label with a distinct color per state. */
export default function Chip({
  tone = "gray",
  dark = false,
  icon,
  children,
}: {
  tone?: ChipTone;
  dark?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}) {
  const [bg, fg] = (dark ? DARK : LIGHT)[tone];
  return (
    <span className="chip" style={{ background: bg, color: fg }}>
      {icon}
      {children}
    </span>
  );
}

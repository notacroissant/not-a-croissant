"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A small "?" help affordance used across the admin panel. On desktop it opens
 * on hover; on touch it toggles on tap and closes on outside-tap. The bubble is
 * always in the DOM and shown via CSS (.helptip.open / :hover) so it works on
 * both without JS timing quirks. Keep `text` short and plain-language.
 */
export default function HelpTip({ text, align = "center" }: { text: string; align?: "center" | "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocDown(e: MouseEvent | TouchEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("touchstart", onDocDown);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("touchstart", onDocDown);
    };
  }, [open]);

  return (
    <span ref={ref} className={`helptip${open ? " open" : ""}`}>
      <button
        type="button"
        className="helptip-btn"
        aria-label="Ayuda"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setOpen((o) => !o);
        }}
      >
        ?
      </button>
      <span role="tooltip" className={`helptip-bubble helptip-${align}`}>
        {text}
      </span>
    </span>
  );
}

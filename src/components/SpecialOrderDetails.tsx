"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { SiteTextData } from "@/lib/i18n/siteText";

// The special-order form has its own hooks and network requests. Keep it out
// of the critical homepage bundle until somebody opens the disclosure.
const PreorderForm = dynamic(() => import("@/components/PreorderForm"));

export default function SpecialOrderDetails({
  label,
  text,
  menu,
}: {
  label: string;
  text: SiteTextData;
  menu: string[];
}) {
  const [hasOpened, setHasOpened] = useState(false);

  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const element = details.current;
    if (!element) return;
    function reveal() {
      if (!element || window.location.hash !== "#special-orders") return;
      element.open = true;
      element.querySelector("summary")?.focus({ preventScroll: true });
      element.scrollIntoView({ block: "start", behavior: "instant" });
    }
    function followLink(event: MouseEvent) {
      if (event.target instanceof Element && event.target.closest('a[href="#special-orders"]') &&
          !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (element) element.open = true;
      }
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    document.addEventListener("click", followLink);
    return () => {
      window.removeEventListener("hashchange", reveal);
      document.removeEventListener("click", followLink);
    };
  }, []);

  return (
    <details
      ref={details}
      className="special-order"
      id="special-orders"
      onToggle={(event) => {
        if (event.currentTarget.open) setHasOpened(true);
      }}
    >
      <summary>{label}</summary>
      {/* Keep it mounted after the first open: closing and reopening must not
          discard a customer's partially completed enquiry. */}
      {hasOpened && <PreorderForm text={text} menu={menu} specialInquiry />}
    </details>
  );
}

"use client";

import { useState } from "react";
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

  return (
    <details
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

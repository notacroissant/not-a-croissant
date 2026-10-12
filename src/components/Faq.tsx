"use client";

import { MIN_LEAD_HOURS } from "@/lib/catalog";
import { MIN_DELIVERY_MEDIALUNAS } from "@/lib/deliveryMinimum";
import Link from "next/link";
import { useState } from "react";
import type { MessageKey } from "@/lib/i18n";
import { bindText, type SiteTextData } from "@/lib/i18n/siteText";
import Collapse from "@/components/ui/Collapse";
import { ORDER_SUPPORT_EMAIL } from "@/lib/orderSupport";

// Service answers are tied to checkout rules; marketing overrides cannot change them.
const FAQ_KEYS: { q: MessageKey; a: MessageKey; href?: string; link?: MessageKey }[] = [
  { q: "ordering.faqOrderQuestion", a: "ordering.faqOrder" },
  { q: "ordering.faqLeadQuestion", a: "ordering.faqLead" },
  { q: "ordering.faqPickupQuestion", a: "ordering.faqPickup" },
  { q: "ordering.faqDeliveryQuestion", a: "ordering.faqDelivery" },
  { q: "ordering.faqPaymentQuestion", a: "ordering.faqPayment" },
  { q: "ordering.faqRecoveryQuestion", a: "ordering.faqRecovery" },
  { q: "ordering.faqSpecialQuestion", a: "ordering.faqSpecial", href: "#special-orders", link: "ordering.faqSpecialLink" },
  { q: "ordering.faqChangesQuestion", a: "ordering.faqChanges", href: "/refunds", link: "ordering.faqChangesLink" },
];

export default function Faq({ text }: { text: SiteTextData }) {
  const { t } = bindText(text);
  const [open, setOpen] = useState(-1);
  const vars = { hours: MIN_LEAD_HOURS, minimum: MIN_DELIVERY_MEDIALUNAS };
  return (
    <>
      {FAQ_KEYS.map((f, i) => {
        const isOpen = open === i;
        return (
          <div key={i} style={{ borderBottom: "1px solid rgb(var(--ink-rgb) / .2)" }}>
            <button
              type="button"
              className="nac-faq-q"
              aria-expanded={isOpen}
              aria-controls={`faq-a-${i}`}
              onClick={() => setOpen(isOpen ? -1 : i)}
            >
              <span>{t(f.q)}</span>
              <span className={`nac-faq-sign${isOpen ? " is-open" : ""}`} aria-hidden>
                <i />
                <i />
              </span>
            </button>
            <Collapse open={isOpen}>
              <div id={`faq-a-${i}`} style={{ padding: "0 4px 24px" }}>
                <p style={{ margin: 0, fontSize: 15, lineHeight: 1.65, color: "rgb(var(--ink-rgb) / .8)" }}>
                  {t(f.a, vars)}
                </p>
                {f.q === "ordering.faqChangesQuestion" && <a href={`mailto:${ORDER_SUPPORT_EMAIL}`} style={{ display: "block", marginTop: 12, fontSize: 15, fontWeight: 600, textDecoration: "underline" }}>{ORDER_SUPPORT_EMAIL}</a>}
                {f.href && f.link && <Link href={f.href} style={{ display: "inline-block", marginTop: 12, fontSize: 15, fontWeight: 600, textDecoration: "underline" }}>{t(f.link)}</Link>}
              </div>
            </Collapse>
          </div>
        );
      })}
    </>
  );
}



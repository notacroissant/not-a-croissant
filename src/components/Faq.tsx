"use client";

import { MIN_LEAD_HOURS } from "@/lib/catalog";
import { MIN_DELIVERY_MEDIALUNAS } from "@/lib/deliveryMinimum";
import { useState } from "react";
import type { MessageKey } from "@/lib/i18n";
import { bindText, type SiteTextData } from "@/lib/i18n/siteText";
import Collapse from "@/components/ui/Collapse";

// FAQ entries reference message keys; text is resolved per locale at render time.
const FAQ_KEYS: { q: MessageKey; a: MessageKey }[] = [
  { q: "faq.q1", a: "faq.a1" },
  { q: "faq.q2", a: "faq.a2" },
  { q: "faq.q3", a: "ordering.faqOrder" },
  { q: "faq.q4", a: "ordering.faqLead" },
  { q: "faq.q5", a: "faq.a5" },
  { q: "faq.q6", a: "ordering.faqDelivery" },
  { q: "faq.q7", a: "ordering.faqSpecial" },
  { q: "faq.q8", a: "ordering.faqPrices" },
  { q: "faq.q9", a: "ordering.faqPayment" },
  { q: "ordering.faqRecoveryQuestion", a: "ordering.faqRecovery" },
];

/**
 * `menu` is the live catalog rendered as lines ("🥐 Clásicas fresh — $30 / docena").
 * Two of the answers list every product with its price; they used to be frozen
 * prose in the dictionaries, which is how they drifted from what the shop charges.
 *
 * The most-clicked thing on the landing, and it used to be the least cared for:
 * each answer mounted and unmounted dry, so the page jumped under your finger
 * every single time. Now it opens at its own height, the "+" turns into a "−",
 * and the question is a real button — it was a <div onClick>, unreachable by
 * keyboard, which on a page that answers "how do I pay you" is not a detail.
 */
export default function Faq({ text, menu }: { text: SiteTextData; menu: string[] }) {
  // Viene ya resuelto desde el servidor, con los textos que el obrador cambió
  // en el panel. El porqué de que sea dato y no traductor: lib/i18n/siteText.ts.
  const { t } = bindText(text);

  const [open, setOpen] = useState(0);
  const list = menu.join(". ");
  const vars = { list, n: menu.length, hours: MIN_LEAD_HOURS, minimum: MIN_DELIVERY_MEDIALUNAS };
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
              </div>
            </Collapse>
          </div>
        );
      })}
    </>
  );
}


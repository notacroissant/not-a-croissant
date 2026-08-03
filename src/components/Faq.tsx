"use client";

import { useState } from "react";
import { t, type Locale, type MessageKey } from "@/lib/i18n";

// FAQ entries reference message keys; text is resolved per locale at render time.
const FAQ_KEYS: { q: MessageKey; a: MessageKey }[] = [
  { q: "faq.q1", a: "faq.a1" },
  { q: "faq.q2", a: "faq.a2" },
  { q: "faq.q3", a: "faq.a3" },
  { q: "faq.q4", a: "faq.a4" },
  { q: "faq.q5", a: "faq.a5" },
  { q: "faq.q6", a: "faq.a6" },
  { q: "faq.q7", a: "faq.a7" },
  { q: "faq.q8", a: "faq.a8" },
  { q: "faq.q9", a: "faq.a9" },
];

/**
 * `menu` is the live catalog rendered as lines ("🥐 Clásicas fresh — $30 / docena").
 * Two of the answers list every product with its price; they used to be frozen
 * prose in the dictionaries, which is how they drifted from what the shop charges.
 */
export default function Faq({ locale, menu }: { locale: Locale; menu: string[] }) {
  const [open, setOpen] = useState(0);
  const list = menu.join(". ");
  const vars = { list, n: menu.length };
  return (
    <>
      {FAQ_KEYS.map((f, i) => {
        const isOpen = open === i;
        return (
          <div key={i} style={{ borderBottom: "1px solid rgba(59,10,10,.2)" }}>
            <div
              onClick={() => setOpen(isOpen ? -1 : i)}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 20,
                padding: "22px 4px",
                cursor: "pointer",
              }}
            >
              <div style={{ fontSize: 17, fontWeight: 700 }}>{t(locale, f.q)}</div>
              <div
                className="display"
                style={{ fontSize: 20, color: "var(--terracotta)", flex: "none" }}
              >
                {isOpen ? "−" : "+"}
              </div>
            </div>
            {isOpen && (
              <div
                style={{
                  padding: "0 4px 24px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <p style={{ margin: 0, fontSize: 15, lineHeight: 1.65, color: "rgba(59,10,10,.8)" }}>
                  {t(locale, f.a, vars)}
                </p>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

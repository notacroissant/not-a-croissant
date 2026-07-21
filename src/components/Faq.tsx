"use client";

import { useState } from "react";

const FAQ_DATA = [
  {
    q: "What is a medialuna? / ¿Qué es una medialuna?",
    a: "A medialuna is Argentina's pastry — lighter than a croissant, with a subtle sweetness and a signature glaze. The name means 'half moon.' Ours are made from scratch in New York using a 72-hour process. No shortcuts.",
    aEs: "La medialuna es la factura argentina por excelencia — más liviana que un croissant, levemente dulce y con un glaze característico. Las nuestras se hacen desde cero en Nueva York. Sin atajos.",
  },
  {
    q: "What do you offer? / ¿Qué ofrecen?",
    a: "Three varieties: 🥐 Clásicas — Fresh $25/dozen · Frozen $20/dozen. 🍫 Rellenas dulce de leche — $4/unit · $42/dozen. 🧀 Rellenas jamón & queso — $4/unit · $42/dozen.",
    aEs: "Tres variedades: clásicas por docena, rellenas de dulce de leche y rellenas de jamón y queso, por unidad o por docena.",
  },
  {
    q: "How do I order? / ¿Cómo ordeno?",
    a: "Two ways: create an account and order right here — we'll confirm within a few hours — or DM us on Instagram @notacroissantnyc.",
    aEs: "Dos formas: creá una cuenta y ordená acá mismo — confirmamos en pocas horas — o mandanos un DM en Instagram @notacroissantnyc.",
  },
  {
    q: "How far in advance do I need to order? / ¿Con cuánta anticipación tengo que ordenar?",
    a: "At least 24 hours ahead. Every medialuna is made by hand over a 72-hour process, so ordering a day early lets us plan your batch. We'll confirm the final date with you.",
    aEs: "Al menos 24 horas antes. Cada medialuna se hace a mano en un proceso de 72 horas, así que pedir con un día de anticipación nos deja planificar tu horneada. Te confirmamos la fecha final.",
  },
  {
    q: "What's the difference between fresh and frozen? / ¿Cuál es la diferencia entre fresh y frozen?",
    a: "Fresh clásicas are made to order and ready to eat at pickup. Frozen clásicas are shaped and frozen raw — you proof and bake them at home whenever you want.",
    aEs: "Las fresh están listas para comer al retirar. Las frozen las proofás y horneás en casa cuando quieras.",
  },
  {
    q: "Do you offer delivery? / ¿Hacen delivery?",
    a: "Yes, depending on the date and order size. Select 'Delivery' at checkout and we'll confirm availability when we reach out. Pickup in NYC is always available.",
    aEs: "Sí, dependiendo de la fecha y la cantidad. Elegí 'Delivery' en el checkout. El retiro en NYC siempre está disponible.",
  },
  {
    q: "Can I order for events or in bulk? / ¿Puedo ordenar para eventos o en cantidad?",
    a: "Absolutely. We do corporate orders, brunches, pop-ups, and gifting. Use the notes field at checkout or DM us directly.",
    aEs: "Sí. Hacemos pedidos corporativos, brunches, pop-ups y regalos. Usá el campo de notas o escribinos directamente.",
  },
  {
    q: "How much do they cost? / ¿Cuánto cuestan?",
    a: "🥐 Clásicas: Fresh $25/dozen · Frozen $20/dozen. 🍫 Rellenas dulce de leche and 🧀 rellenas jamón & queso: $4/unit or $42/dozen. Delivery depends on date and order size; pickup in NYC is free.",
    aEs: "🥐 Clásicas: fresh $25/docena · frozen $20/docena. 🍫 Rellenas de dulce de leche y 🧀 jamón & queso: $4/unidad o $42/docena. El delivery depende de la fecha y la cantidad; el pickup en NYC es gratis.",
  },
  {
    q: "How do I pay? / ¿Cómo pago?",
    a: "Online with card, Apple Pay, or Google Pay (secure checkout via Stripe), or by Zelle. If you pay by Zelle, just upload a photo of the receipt at checkout and we'll confirm your payment.",
    aEs: "Online con tarjeta, Apple Pay o Google Pay (checkout seguro con Stripe), o por Zelle. Si pagás por Zelle, subís una foto del comprobante en el checkout y te confirmamos el pago.",
  },
];

export default function Faq() {
  const [open, setOpen] = useState(0);
  return (
    <>
      {FAQ_DATA.map((f, i) => {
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
              <div style={{ fontSize: 17, fontWeight: 700 }}>{f.q}</div>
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
                  {f.a}
                </p>
                <p
                  style={{
                    margin: 0,
                    fontSize: 14,
                    lineHeight: 1.65,
                    color: "rgba(59,10,10,.55)",
                    fontStyle: "italic",
                  }}
                >
                  {f.aEs}
                </p>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

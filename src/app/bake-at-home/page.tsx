import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getServerLocale } from "@/lib/i18n/server";
import { localeHref, seoMetadata } from "@/lib/seo";
import "./bake-at-home.css";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return seoMetadata("/bake-at-home", locale,
    locale === "es" ? "Cómo hornear medialunas congeladas | Not a Croissant" : "How to Bake Frozen Argentine Medialunas | Not a Croissant",
    locale === "es" ? "Aprende a descongelar, leudar y hornear las medialunas clásicas de NOT en casa, paso a paso." : "Learn how to unpack, proof and bake NOT's frozen classic medialunas at home, step by step.");
}

export default async function BakeAtHomePage() {
  const language = await getServerLocale();
  const es = language === "es";

  const c = es ? {
    eyebrow: "NOT A CROISSANT · GUÍA EN CASA",
    title: "TU HORNO. NUESTRAS MEDIALUNAS.",
    subtitle: "Del paquete envasado al vacío a la medialuna recién horneada: instrucciones paso a paso.",
    only: "Solo para medialunas clásicas SIN RELLENO.",
    reference: "TEMPERATURA DE REFERENCIA",
    tempNote: "Lugar templado, sin calor directo",
    time: "TIEMPO ORIENTATIVO",
    timeNote: "El tamaño manda, no el reloj",
    oven: "HORNEADO",
    ovenNote: "Horno precalentado",
    step1: "ABRIR EL ENVASE Y LEUDAR",
    step1a: "Mantén el paquete al vacío en el congelador hasta que vayas a comenzar. Abre la bolsa con unas tijeras sin dañar la masa y saca con cuidado las medialunas todavía congeladas. Retira el plástico: nunca las dejes fermentar ni las hornees dentro de la bolsa.",
    step1b: "Colócalas sobre una bandeja fría con papel de horno, separadas unos 5 cm. Cúbrelas holgadamente sin que el plástico toque la masa. Déjalas leudar en un lugar templado, idealmente a 24 °C (75 °F), unas 5–6 horas como referencia.",
    step1c: "Estarán listas cuando estén infladas, casi hayan duplicado su tamaño y tiemblen ligeramente al mover con cuidado la bandeja. Si la habitación está más fría, necesitarán más tiempo.",
    step2: "HORNEAR",
    step2a: "Precalienta bien el horno a 175 °C (350 °F). Retira la cubierta, coloca la bandeja en la rejilla central y hornea entre 15 y 20 minutos, hasta que estén uniformemente doradas.",
    step2b: "Opcional: pincela suavemente con huevo batido antes de hornear para conseguir más brillo. Cada horno es diferente: observa el color en los últimos minutos.",
    step3: "EL TOQUE FINAL",
    step3a: "En cuanto salgan del horno, pincela las medialunas calientes con el almíbar incluido. Déjalas reposar un momento y disfrútalas tibias.",
    tipsTitle: "TRES CLAVES PARA QUE SALGAN BIEN",
    tip1: "Conserva la bolsa al vacío cerrada y congelada hasta el momento de comenzar. No la uses para fermentar ni hornear.",
    tip2: "Evita radiadores, horno encendido o calor directo: la manteca puede fundirse antes de tiempo.",
    tip3: "Las 5–6 horas son orientativas. Prioriza el volumen y el movimiento de la masa.",
    noteTitle: "IMPORTANTE",
    note: "Esta guía es para las medialunas clásicas congeladas de NOT sin relleno. No utilices este método para medialunas con crema, jamón, queso u otros rellenos perecederos.",
    footerTitle: "¿Cómo quedaron?",
    footerSub: "Enséñanos tu horneada: etiqueta a @notacroissantnyc.",
    shop: "Volver a la tienda",
  } : {
    eyebrow: "NOT A CROISSANT · AT-HOME GUIDE",
    title: "YOUR OVEN. OUR MEDIALUNAS.",
    subtitle: "From the vacuum-sealed frozen pack to freshly baked medialunas, step by step.",
    only: "For classic UNFILLED frozen medialunas only.",
    reference: "IDEAL PROOFING TEMPERATURE",
    tempNote: "A warm spot, away from direct heat",
    time: "APPROXIMATE PROOFING TIME",
    timeNote: "Watch the dough, not the clock",
    oven: "BAKE",
    ovenNote: "Preheated oven",
    step1: "UNPACK AND PROOF",
    step1a: "Keep the vacuum-sealed package in the freezer until you are ready to start. Carefully cut open the bag with scissors, avoiding the dough, and gently remove the medialunas while still frozen. Discard the plastic: never proof or bake inside the bag.",
    step1b: "Arrange on a cool, parchment-lined tray, about 2 in (5 cm) apart. Cover loosely without touching the dough. Let rise in a warm spot, ideally 75 °F (24 °C), for approximately 5–6 hours as a guide.",
    step1c: "They are ready when puffy, nearly doubled in size and gently wobbling when you carefully shake the tray. A cooler room may require more time.",
    step2: "BAKE",
    step2a: "Fully preheat the oven to 350 °F (175 °C). Remove the cover, place the tray on the middle rack and bake for about 15–20 minutes until evenly golden brown.",
    step2b: "Optional: brush lightly with beaten egg before baking for a shinier finish. Ovens vary, so keep an eye on the color near the end.",
    step3: "FINISH",
    step3a: "As soon as they come out of the oven, brush the hot medialunas with the included syrup. Let them rest briefly and enjoy warm.",
    tipsTitle: "THREE KEYS TO A GREAT BAKE",
    tip1: "Keep the vacuum-sealed bag closed and frozen until you are ready to start. Do not use the bag for proofing or baking.",
    tip2: "Avoid radiators, hot ovens and direct heat: the butter can soften too much.",
    tip3: "The 5–6 hour window is only an estimate. The size and feel of the dough tell you when it's ready.",
    noteTitle: "IMPORTANT",
    note: "This guide is for NOT's classic unfilled frozen medialunas only. Do not use this method for pastry cream, ham, cheese or other perishable filled varieties.",
    footerTitle: "How did yours turn out?",
    footerSub: "Show us your bake: tag @notacroissantnyc.",
    shop: "Back to the shop",
  };

  return (
    <main className="bake-guide" lang={es ? "es" : "en"}>
      <header className="bake-header">
        <div className="bake-wrap bake-header-inner">
          <Link href={localeHref("/", language)} className="bake-logo" aria-label="Not a Croissant home">
            <Image src="/brand-medialuna.svg" width={42} height={32} alt="" unoptimized />
            <span>NOT A<br />CROISSANT</span>
          </Link>
          <nav className="bake-header-nav" aria-label="Language and shop">
            <div className="bake-languages" aria-label="Language">
              <Link href="/bake-at-home?lang=en" className={!es ? "active" : ""} aria-current={!es ? "page" : undefined}>EN</Link>
              <Link href="/bake-at-home?lang=es" className={es ? "active" : ""} aria-current={es ? "page" : undefined}>ES</Link>
            </div>
            <Link href={localeHref("/app", language)} className="bake-shop">{c.shop} <span aria-hidden="true">↗</span></Link>
          </nav>
        </div>
      </header>

      <section className="bake-hero">
        <div className="bake-wrap bake-hero-grid">
          <div>
            <p className="bake-eyebrow">{c.eyebrow}</p>
            <h1>{c.title}</h1>
            <p className="bake-hero-subtitle">{c.subtitle}</p>
            <p className="bake-only">{c.only}</p>
          </div>
          <div className="bake-metrics" aria-label={es ? "Guía rápida" : "Quick reference"}>
            <div><span>{c.reference}</span><strong>24 °C / 75 °F</strong><small>{c.tempNote}</small></div>
            <div><span>{c.time}</span><strong>~5–6 h</strong><small>{c.timeNote}</small></div>
            <div><span>{c.oven}</span><strong>175 °C / 350 °F</strong><small>15–20 min · {c.ovenNote}</small></div>
          </div>
        </div>
      </section>

      <div className="bake-wrap bake-main">
        <article className="bake-step bake-proof-card">
          <div className="bake-step-index">01</div>
          <div className="bake-step-copy">
            <h2>{c.step1}</h2>
            <p>{c.step1a}</p><p>{c.step1b}</p><p>{c.step1c}</p>
          </div>
        </article>

        <div className="bake-small-steps">
          <article className="bake-step">
            <div className="bake-step-index">02</div>
            <div className="bake-step-copy">
              <h2>{c.step2}</h2><p>{c.step2a}</p><p>{c.step2b}</p>
            </div>
          </article>
          <article className="bake-step">
            <div className="bake-step-index">03</div>
            <div className="bake-step-copy">
              <h2>{c.step3}</h2><p>{c.step3a}</p>
            </div>
          </article>
        </div>

        <section className="bake-details">
          <div className="bake-tips">
            <h2>{c.tipsTitle}</h2>
            <ul><li>{c.tip1}</li><li>{c.tip2}</li><li>{c.tip3}</li></ul>
          </div>
          <aside className="bake-important"><h2>{c.noteTitle}</h2><p>{c.note}</p></aside>
        </section>
      </div>

      <footer className="bake-footer">
        <div className="bake-wrap bake-footer-inner">
          <div><p className="bake-footer-eyebrow">NOT A CROISSANT · NYC</p><h2>{c.footerTitle}</h2><p>{c.footerSub}</p></div>
          <div className="bake-footer-actions">
            <a href="https://www.instagram.com/notacroissantnyc/" target="_blank" rel="noopener noreferrer">@notacroissantnyc ↗</a>
            <Link href={localeHref("/products/cz", language)}>{es ? "Ver las congeladas" : "Shop frozen classics"} ↗</Link>
          </div>
        </div>
      </footer>
    </main>
  );
}

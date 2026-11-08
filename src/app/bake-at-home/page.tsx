import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getServerLocale } from "@/lib/i18n/server";
import "./bake-at-home.css";

export const metadata: Metadata = {
  title: "Bake at Home | Not a Croissant",
  description: "A step-by-step guide to proofing and baking NOT's frozen classic medialunas at home.",
  robots: { index: false, follow: true },
};

type GuideProps = {
  searchParams: Promise<{ lang?: string }>;
};

export default async function BakeAtHomePage({ searchParams }: GuideProps) {
  const params = await searchParams;
  const language = params.lang === "es" || params.lang === "en" ? params.lang : await getServerLocale();
  const es = language === "es";

  const c = es ? {
    eyebrow: "NOT A CROISSANT · GUÍA EN CASA",
    title: "TU HORNO. NUESTRAS MEDIALUNAS.",
    subtitle: "Todo lo que necesitas para hornear tus medialunas clásicas congeladas, paso a paso.",
    only: "Solo para medialunas clásicas SIN RELLENO.",
    reference: "TEMPERATURA DE REFERENCIA",
    tempNote: "Lugar templado, sin calor directo",
    time: "TIEMPO ORIENTATIVO",
    timeNote: "El tamaño manda, no el reloj",
    oven: "HORNEADO",
    ovenNote: "Horno precalentado",
    step1: "PREPARAR Y LEUDAR",
    step1a: "Saca las medialunas del congelador cuando vayas a empezar. Colócalas sobre una bandeja fría con papel de horno, separadas unos 5 cm.",
    step1b: "Cúbrelas con una tapa o film holgado que no toque la masa. Déjalas en un lugar templado, idealmente a 24 °C (75 °F), unas 5–6 horas como referencia.",
    step1c: "Estarán listas cuando estén infladas, casi hayan duplicado su tamaño y tiemblen ligeramente al mover con cuidado la bandeja. Si la habitación está más fría, necesitarán más tiempo.",
    before: "ANTES",
    beforeSub: "Pequeñas y compactas",
    after: "LISTAS PARA EL HORNO",
    afterSub: "Infladas y con ligero movimiento",
    photoNote: "Imágenes ilustrativas provisionales; se sustituirán por fotografías reales de NOT.",
    step2: "HORNEAR",
    step2a: "Precalienta bien el horno a 175 °C (350 °F). Retira la cubierta, coloca la bandeja en la rejilla central y hornea entre 15 y 20 minutos, hasta que estén uniformemente doradas.",
    step2b: "Opcional: pincela suavemente con huevo batido antes de hornear para conseguir más brillo. Cada horno es diferente: observa el color en los últimos minutos.",
    step3: "EL TOQUE FINAL",
    step3a: "En cuanto salgan del horno, pincela las medialunas calientes con el almíbar incluido. Déjalas reposar un momento y disfrútalas tibias.",
    tipsTitle: "TRES CLAVES PARA QUE SALGAN BIEN",
    tip1: "Conserva el producto congelado hasta el momento de comenzar.",
    tip2: "Evita radiadores, horno encendido o calor directo: la manteca puede fundirse antes de tiempo.",
    tip3: "Las 5–6 horas son orientativas. Prioriza el volumen y el movimiento de la masa.",
    noteTitle: "IMPORTANTE",
    note: "Esta guía es para las medialunas clásicas congeladas de NOT sin relleno. No utilices este método para medialunas con crema, jamón, queso u otros rellenos perecederos.",
    footerTitle: "¿Cómo quedaron?",
    footerSub: "Enséñanos tu horneada: etiqueta a @notacroissantnyc.",
    shop: "Volver a la tienda",
    photoDisclaimer: "Fotos provisionales creadas como referencia visual.",
  } : {
    eyebrow: "NOT A CROISSANT · AT-HOME GUIDE",
    title: "YOUR OVEN. OUR MEDIALUNAS.",
    subtitle: "Everything you need to proof and bake your frozen classic medialunas at home.",
    only: "For classic UNFILLED frozen medialunas only.",
    reference: "IDEAL PROOFING TEMPERATURE",
    tempNote: "A warm spot, away from direct heat",
    time: "APPROXIMATE PROOFING TIME",
    timeNote: "Watch the dough, not the clock",
    oven: "BAKE",
    ovenNote: "Preheated oven",
    step1: "ARRANGE AND PROOF",
    step1a: "Remove the medialunas from the freezer when you are ready to begin. Place on a cool, parchment-lined baking tray, about 2 in (5 cm) apart.",
    step1b: "Cover with a roomy lid or loose wrap that does not touch the dough. Let rise in a warm spot, ideally 75 °F (24 °C), for approximately 5–6 hours as a guide.",
    step1c: "They are ready when puffy, nearly doubled in size and gently wobbling when you carefully shake the tray. A cooler room may require more time.",
    before: "BEFORE",
    beforeSub: "Small and firm",
    after: "READY TO BAKE",
    afterSub: "Puffy, with a gentle wobble",
    photoNote: "Temporary illustrative images; these will be replaced with actual NOT photos.",
    step2: "BAKE",
    step2a: "Fully preheat the oven to 350 °F (175 °C). Remove the cover, place the tray on the middle rack and bake for about 15–20 minutes until evenly golden brown.",
    step2b: "Optional: brush lightly with beaten egg before baking for a shinier finish. Ovens vary, so keep an eye on the color near the end.",
    step3: "FINISH",
    step3a: "As soon as they come out of the oven, brush the hot medialunas with the included syrup. Let them rest briefly and enjoy warm.",
    tipsTitle: "THREE KEYS TO A GREAT BAKE",
    tip1: "Keep your medialunas frozen until you are ready to begin.",
    tip2: "Avoid radiators, hot ovens and direct heat: the butter can soften too much.",
    tip3: "The 5–6 hour window is only an estimate. The size and feel of the dough tell you when it's ready.",
    noteTitle: "IMPORTANT",
    note: "This guide is for NOT's classic unfilled frozen medialunas only. Do not use this method for pastry cream, ham, cheese or other perishable filled varieties.",
    footerTitle: "How did yours turn out?",
    footerSub: "Show us your bake: tag @notacroissantnyc.",
    shop: "Back to the shop",
    photoDisclaimer: "Temporary generated photos for visual reference.",
  };

  return (
    <main className="bake-guide" lang={es ? "es" : "en"}>
      <header className="bake-header">
        <div className="bake-wrap bake-header-inner">
          <Link href="/" className="bake-logo" aria-label="Not a Croissant home">
            <Image src="/brand-medialuna.svg" width={42} height={32} alt="" unoptimized />
            <span>NOT A<br />CROISSANT</span>
          </Link>
          <nav className="bake-header-nav" aria-label="Language and shop">
            <div className="bake-languages" aria-label="Language">
              <Link href="/bake-at-home?lang=en" className={!es ? "active" : ""} aria-current={!es ? "page" : undefined}>EN</Link>
              <Link href="/bake-at-home?lang=es" className={es ? "active" : ""} aria-current={es ? "page" : undefined}>ES</Link>
            </div>
            <Link href="/app" className="bake-shop">{c.shop} <span aria-hidden="true">↗</span></Link>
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
          <div className="bake-metrics" aria-label="Quick reference">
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
          <div className="bake-photo-grid">
            <figure>
              <Image src="/bake-at-home/before.webp" width={320} height={218} alt={es ? "Tres medialunas crudas, pequeñas, antes de leudar (imagen ilustrativa)" : "Three smaller raw medialunas before proofing (illustrative image)"} unoptimized />
              <figcaption><b>{c.before}</b><span>{c.beforeSub}</span></figcaption>
            </figure>
            <figure>
              <Image src="/bake-at-home/after.webp" width={320} height={218} alt={es ? "Tres medialunas crudas visiblemente infladas tras leudar (imagen ilustrativa)" : "Three puffed raw medialunas after proofing (illustrative image)"} unoptimized />
              <figcaption><b>{c.after}</b><span>{c.afterSub}</span></figcaption>
            </figure>
          </div>
          <p className="bake-photo-note">{c.photoNote}</p>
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
            <Link href="/app">{c.shop} ↗</Link>
          </div>
        </div>
        <p className="bake-final-note">{c.photoDisclaimer}</p>
      </footer>
    </main>
  );
}

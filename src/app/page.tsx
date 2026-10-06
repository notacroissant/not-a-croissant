import Link from "next/link";
import Image from "next/image";
import Faq from "@/components/Faq";
import NewsletterForm from "@/components/NewsletterForm";
import PreorderForm from "@/components/PreorderForm";
import { OrderEntry } from "@/components/OrderInformation";
import PreorderBadge from "@/components/PreorderBadge";
import LandingNav from "@/components/LandingNav";
import Reveal, { CountUp, Stagger } from "@/components/ui/Reveal";
import { siteTextData } from "@/lib/i18n/textsServer";
import { bindText } from "@/lib/i18n/siteText";
import { getServerLocale } from "@/lib/i18n/server";
import { getSiteMedia } from "@/lib/firebase/siteMediaServer";
import { getActiveCatalog } from "@/lib/firebase/catalogServer";
import { MIN_LEAD_HOURS, menuLine, priceLabel, productName } from "@/lib/catalog";
import { MIN_DELIVERY_MEDIALUNAS } from "@/lib/deliveryMinimum";
import { canOptimize } from "@/lib/imageHost";
import Icon from "@/components/ui/Icon";
import "./landing.css";

/**
 * A photo that fills its (positioned) parent, through next/image when the URL
 * is on a host next.config.mjs allows and as a plain <img> when it isn't — the
 * owner can paste any address into the admin, and an unoptimizable one has to
 * come back heavy, not broken.
 */
function Photo({
  src,
  alt,
  sizes,
  priority,
  className,
}: {
  src: string;
  alt: string;
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  if (canOptimize(src)) {
    return <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className={className} style={{ objectFit: "cover" }} />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      className={className}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
    />
  );
}

// Optional hero background video (mp4/webm URL). Falls back to the still image.
const HERO_VIDEO = process.env.NEXT_PUBLIC_HERO_VIDEO || "";

// Verbatim excerpts from customer messages supplied by the owner, previously
// shared in the brand's Instagram stories. Keep the original language and do
// not infer ratings, customer names or purchase verification from screenshots.
const CUSTOMER_TESTIMONIALS = [
  { id: "taste-of-home", lang: "es", quote: "estoy en usa hace 5 años y es la primera vez que como medialunas tan ricas como las de casa!" },
  { id: "comfort", lang: "es", quote: "Un total mimo al alma. Mil mil mil gracias!!!!" },
  { id: "order-again", lang: "en", quote: "They were so good!!! We loved them! Definitely will order more soon" },
] as const;

// Re-render at most every 10 min so photo changes from the admin show up.
export const revalidate = 600;

export default async function HomePage() {
  const locale = await getServerLocale();
  // Los textos que el obrador cambió desde el panel, ya mezclados con los del
  // código. Se resuelve AQUÍ, en el servidor, y baja como prop a los
  // componentes cliente de esta página: así el HTML ya sale con el texto bueno
  // y el navegador no tiene que corregirlo después.
  const [text, media, products] = await Promise.all([siteTextData(locale), getSiteMedia(), getActiveCatalog()]);
  const { t } = bindText(text);
  // The carta comes from the real catalog, not from copy written by hand: that
  // is how the landing ended up advertising last season's prices. A product the
  // owner deactivates in the panel now disappears from here on its own.
  return (
    <main className="landing-page">
      <LandingNav text={text} />

      <section id="hero" tabIndex={-1} className="landing-hero">
        <div className="landing-hero-inner">
          <div className="landing-hero-copy">
            <span className="brand-eyebrow">NOT A CROISSANT™ · NEW YORK</span>
            <h1 className="display">{t("landing.hero.title")}<br />{t("landing.hero.better")}</h1>
            <p>{t("landing.hero.subtitle")}</p>
            <div className="landing-hero-actions">
              <Link href="/app" className="btn btn-cream">{t("ordering.cta")}<Icon name="arrowRight" size={19} /></Link>
              <a href="#how">{t("landing.hero.howItWorks")}<Icon name="chevronDown" size={16} /></a>
            </div>
            <PreorderBadge text={text} />
          </div>
          <div className="landing-hero-photo">
            {HERO_VIDEO ? <video autoPlay muted loop playsInline poster={media.heroUrl}><source src={HERO_VIDEO} /></video> :
              <Photo src={media.heroUrl} alt={locale === "es" ? "Medialunas de NOT, recién hechas en Nueva York" : "NOT medialunas, made in New York"} sizes="(min-width: 861px) 50vw, 100vw" priority />}
            <span className="landing-photo-label">72H · HANDMADE IN NYC</span>
          </div>
        </div>
      </section>

      {/* ORDER */}
      <section id="order" style={{ padding: "100px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", background: "var(--cream)" }}>
        <Reveal>
          <div className="brand-eyebrow" style={{ marginBottom: 16 }}>
            {t("landing.order.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: "0 0 18px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            {t("ordering.menuTitle")}
          </h2>
          <p style={{ margin: "0 0 32px", fontSize: 16, lineHeight: 1.6, maxWidth: 560 }}>
            {t("ordering.menuBody")}
          </p>
        </Reveal>
        <div className="order-grid">
          <Stagger style={{ display: "flex", flexDirection: "column", gap: 16 }} step={60}>
            {[
              ...products.map((p) => ({
                key: p.id,
                photo: p.imageUrl || "",
                title: productName(p, locale),
                sub: priceLabel(p, locale),
              })),
            ].map((row, i) => (
              <div
                key={row.key}
                className="landing-menu-row"
              >
                {row.photo ? <div className="nac-carta-photo nac-zoom"><Photo src={row.photo} alt={row.title} sizes="76px" /></div> :
                  <span className="landing-menu-number" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>}
                {/* minWidth 0: a flex child won't shrink past its own content
                    either, and this text is what was making the row too wide. */}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 17 }}>{row.title}</div>
                  <div style={{ fontSize: 14, color: "rgb(var(--ink-rgb) / .7)", marginTop: 3 }}>{row.sub}</div>
                </div>
              </div>
            ))}
          </Stagger>
          <div>
            <OrderEntry locale={locale} />
            <details className="special-order" id="special-orders">
              <summary>{t("ordering.specialTitle")}</summary>
              <PreorderForm text={text} menu={products.map((p) => menuLine(p, locale))} specialInquiry />
            </details>
          </div>
        </div>

        {/* CÓMO SE PIDE, en tres pasos. Vivía en su propia sección por encima
            de ésta, y eran 1.360px —una pantalla y media de teléfono— entre la
            persona y el formulario. Explicar cómo se pide justo antes de dejar
            pedir suena razonable y no lo es: quien llega desde Instagram ya
            viene decidido, y quien duda tiene los tres pasos aquí mismo, a un
            dedo del formulario en vez de por encima de él.

            Conserva el id="how": el botón "Cómo funciona" del hero apunta aquí,
            y ahora aterriza al lado del formulario en vez de lejos de él. */}
        {/* scrollMarginTop: la barra de arriba es fija y tapaba la mitad del
            titular al saltar hasta aquí. */}
        <div id="how" style={{ marginTop: 90, scrollMarginTop: 92 }}>
          <Reveal>
            <div className="brand-eyebrow" style={{ marginBottom: 16 }}>
              {t("landing.how.eyebrow")}
            </div>
            {/* Un punto por debajo del titular de la sección: aquí es un
                subtítulo, no el encabezado que compite con "¿Quieres una?". */}
            <h2 className="display" style={{ margin: "0 0 40px", fontSize: "clamp(32px,5vw,44px)", lineHeight: 1 }}>
              {t("landing.how.title")}
            </h2>
          </Reveal>
        <Stagger className="three-col">
          {[
            {
              n: "01",
              title: t("ordering.step1Title"),
              body: t("ordering.step1Body", { minimum: MIN_DELIVERY_MEDIALUNAS }),
            },
            {
              n: "02",
              title: t("ordering.step2Title"),
              body: t("ordering.step2Body", { hours: MIN_LEAD_HOURS }),
            },
            {
              n: "03",
              title: t("ordering.step3Title"),
              body: t("ordering.step3Body"),
            },
          ].map((c) => (
            <div
              key={c.n}
              style={{
                border: "1px solid rgb(var(--ink-rgb) / .2)",
                borderRadius: "var(--radius-card)",
                padding: 34,
                height: "100%",
                display: "flex",
                flexDirection: "column",
                gap: 14,
              }}
            >
              <div className="display" style={{ fontSize: 15, color: "var(--terracotta)" }}>{c.n}</div>
              <h3 style={{ margin: 0, fontSize: 21, fontWeight: 700 }}>{c.title}</h3>
              <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: "rgb(var(--ink-rgb) / .75)" }}>{c.body}</p>
            </div>
          ))}
        </Stagger>
        </div>
      </section>


      {/* STORY */}
      <Reveal as="section" id="story" className="two-col" style={{ padding: "100px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", borderBottom: "1px solid rgb(var(--ink-rgb) / .15)" }}>
        <div>
          <div className="brand-eyebrow" style={{ marginBottom: 16 }}>
            {t("landing.story.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: 0, fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            {t("landing.story.title1")}
            <br />
            {t("landing.story.title2")}
          </h2>
          <p style={{ margin: "26px 0 0", fontSize: 17, lineHeight: 1.65, color: "rgb(var(--ink-rgb) / .8)", maxWidth: 480 }}>
            {t("landing.story.origin")}
          </p>
          <p style={{ margin: "18px 0 0", fontSize: 17, lineHeight: 1.65, color: "rgb(var(--ink-rgb) / .8)", maxWidth: 480 }}>
            {t("landing.story.body2")}
          </p>
          <p style={{ margin: "18px 0 0", fontSize: 17, lineHeight: 1.65, color: "rgb(var(--ink-rgb) / .8)", maxWidth: 480 }}>
            {t("landing.story.body3")}
          </p>
        </div>
        <div className="nac-zoom landing-feature-photo">
          <Photo src={media.storyUrl} alt="Medialuna detail" sizes="(min-width: 860px) 50vw, 100vw" />
        </div>
      </Reveal>

      <section id="testimonials" className="landing-testimonials" aria-labelledby="testimonials-title">
        <div className="brand-eyebrow">{t("landing.testimonials.eyebrow")}</div>
        <h2 id="testimonials-title" className="display">{t("landing.testimonials.title")}</h2>
        <p className="landing-testimonials-intro">{t("landing.testimonials.intro")}</p>
        <div className="landing-testimonials-grid">
          {CUSTOMER_TESTIMONIALS.map((review) => (
            <figure className="landing-testimonial" key={review.id}>
              <span className="landing-testimonial-mark" aria-hidden="true">“</span>
              <blockquote lang={review.lang}><p>{review.quote}</p></blockquote>
              <figcaption>{t("landing.testimonials.source")}</figcaption>
            </figure>
          ))}
        </div>
        <a className="landing-testimonials-link" href="https://www.instagram.com/notacroissantnyc/" target="_blank" rel="noopener noreferrer">
          {t("landing.testimonials.instagram")}<Icon name="arrowRight" size={18} />
        </a>
      </section>

      {/* GALLERY — real photos uploaded from the admin ("Fotos de la página") */}
      {media.gallery.length > 0 && (
        <section id="gallery" style={{ padding: "90px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", borderBottom: "1px solid rgb(var(--ink-rgb) / .15)" }}>
          <Reveal>
            <div className="brand-eyebrow" style={{ marginBottom: 16 }}>
              {t("landing.gallery.eyebrow")}
            </div>
            <h2 className="display" style={{ margin: "0 0 34px", fontSize: "clamp(34px,5vw,50px)", lineHeight: 1 }}>
              {t("landing.gallery.title")}
            </h2>
          </Reveal>
          <Stagger
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))",
              gap: 14,
            }}
          >
            {media.gallery.map((url, i) => (
              <div key={url} className="nac-zoom" style={{ position: "relative", height: 280 }}>
                <Photo src={url} alt={`Not a Croissant ${i + 1}`} sizes="(min-width: 900px) 300px, 100vw" />
              </div>
            ))}
          </Stagger>
        </section>
      )}

      {/* PROCESS */}
      <Reveal as="section" id="process" className="two-col" style={{ padding: "100px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", background: "var(--maroon)", color: "var(--cream)" }}>
        <div className="nac-zoom landing-feature-photo">
          <Photo src={media.processUrl} alt="Dough being prepared" sizes="(min-width: 860px) 50vw, 100vw" />
        </div>
        <div>
          <div className="brand-eyebrow" style={{ marginBottom: 16 }}>
            {t("landing.process.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: 0, fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            {t("landing.process.title1")}
            <br />
            {t("landing.process.title2")}
          </h2>
          <p style={{ margin: "26px 0 0", fontSize: 17, lineHeight: 1.65, color: "rgb(var(--cream-rgb) / .8)", maxWidth: 460 }}>
            {t("landing.process.body")}
          </p>
          {/* The three figures climb to their value when they reach the screen.
              Two exceptions: the 0, which is the punchline and doesn't count to
              anything, and the 100%, which IS the claim — counting up from zero,
              the page spent half a second saying "59% from scratch". */}
          <div style={{ display: "flex", gap: 44, marginTop: 40, flexWrap: "wrap" }}>
            {[
              { n: 72, suffix: "h", still: false, label: t("landing.process.stat1") },
              { n: 0, suffix: "", still: false, label: t("landing.process.stat2") },
              { n: 100, suffix: "%", still: true, label: t("landing.process.stat3") },
            ].map((s) => (
              <div key={s.label}>
                <div className="display" style={{ fontSize: 40, color: "var(--gold)" }}>
                  <CountUp value={s.n} suffix={s.suffix} still={s.still} />
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", opacity: 0.75, marginTop: 4 }}>
                  {s.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Reveal>

      {/* SOCIAL PROOF. Era el final de "cómo se pide"; ahora es lo único que
          queda aquí, y se queda a propósito: una frase de alguien que ya la
          probó, justo antes de que la página pida algo. */}
      <section style={{ padding: "100px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", borderBottom: "1px solid rgb(var(--ink-rgb) / .15)" }}>
        <Reveal style={{ margin: "0 auto", maxWidth: 720, textAlign: "center" }}>
          <div className="serif-italic" style={{ fontSize: 30, lineHeight: 1.35, color: "var(--ink)" }}>
            {t("landing.how.quote")}
          </div>
          <div style={{ marginTop: 16, fontSize: 13, fontWeight: 600, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--text-faint)" }}>
            {t("landing.how.quoteAuthor")}
          </div>
        </Reveal>
      </section>

      {/* NEWSLETTER */}
      <Reveal as="section" style={{ padding: "90px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", textAlign: "center", borderBottom: "1px solid rgb(var(--ink-rgb) / .15)" }}>
        <div className="brand-eyebrow" style={{ marginBottom: 16 }}>
          {t("landing.news.eyebrow")}
        </div>
        <h2 className="display" style={{ margin: 0, fontSize: "clamp(34px,5vw,46px)", lineHeight: 1 }}>
          {t("landing.news.title")}
        </h2>
        <p style={{ margin: "20px auto 32px", maxWidth: 460, fontSize: 16, lineHeight: 1.6, color: "rgb(var(--ink-rgb) / .75)" }}>
          {t("landing.news.body")}
        </p>
        <NewsletterForm text={text} />
        <p style={{ margin: "18px 0 0", fontSize: 12, color: "var(--text-faint)" }}>
          {t("landing.news.disclaimer")}
        </p>
      </Reveal>

      {/* FAQ */}
      <section id="faq" style={{ padding: "100px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", maxWidth: 820, margin: "0 auto" }}>
        <Reveal>
          <div className="brand-eyebrow" style={{ marginBottom: 16 }}>
            {t("landing.faq.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: "0 0 40px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            {t("landing.faq.title")}
          </h2>
        </Reveal>
        <Faq text={text} />
      </section>

      {/* FOOTER */}
      <footer className="landing-footer" style={{ background: "var(--maroon)", color: "var(--cream)", padding: "64px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2)) 36px" }}>
        <div className="footer-grid">
          <div>
            <Image
              src="/logo-wordmark-cream.png"
              alt="Not a Croissant™"
              width={131}
              height={44}
              style={{ display: "block", margin: "0 0 18px" }}
            />
            <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: "rgb(var(--cream-rgb) / .7)" }}>
              {t("landing.footer.tagline1")}
              <br />
              {t("landing.footer.tagline2")}
            </p>
          </div>
          <div className="tap-rows" style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "rgb(var(--cream-rgb) / .75)", marginBottom: 4 }}>
              {t("landing.footer.navigate")}
            </div>
            <a href="#story" style={{ color: "var(--cream)" }}>{t("landing.nav.story")}</a>
            <a href="#process" style={{ color: "var(--cream)" }}>{t("landing.nav.process")}</a>
            <a href="#order" style={{ color: "var(--cream)" }}>{t("landing.nav.order")}</a>
            <a href="#faq" style={{ color: "var(--cream)" }}>{t("landing.nav.faq")}</a>
          </div>
          <div className="tap-rows" style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "rgb(var(--cream-rgb) / .75)", marginBottom: 4 }}>
              {t("landing.footer.follow")}
            </div>
            <a href="https://instagram.com/notacroissantnyc" style={{ color: "var(--cream)" }}>@notacroissantnyc</a>
            <Link href="/app" style={{ color: "var(--gold)" }}>{t("ordering.cta")}</Link>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: 52,
            paddingTop: 24,
            borderTop: "1px solid rgb(var(--cream-rgb) / .15)",
            fontSize: 13,
            color: "rgb(var(--cream-rgb) / .75)",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <span>{t("landing.footer.rights")}</span>
          <span className="tap-inline" style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <Link href="/terms" style={{ color: "rgb(var(--cream-rgb) / .7)" }}>{t("landing.footer.terms")}</Link>
            <Link href="/privacy" style={{ color: "rgb(var(--cream-rgb) / .7)" }}>{t("landing.footer.privacy")}</Link>
            <Link href="/refunds" style={{ color: "rgb(var(--cream-rgb) / .7)" }}>{t("landing.footer.refunds")}</Link>
          </span>
        </div>
      </footer>
    </main>
  );
}

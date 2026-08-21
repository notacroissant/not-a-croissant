import Link from "next/link";
import Image from "next/image";
import Faq from "@/components/Faq";
import NewsletterForm from "@/components/NewsletterForm";
import PreorderForm from "@/components/PreorderForm";
import PreorderBadge from "@/components/PreorderBadge";
import LangToggle from "@/components/LangToggle";
import Mascot from "@/components/Mascot";
import Reveal, { CountUp, ScrollSpy, Stagger, Words } from "@/components/ui/Reveal";
import { siteTextData } from "@/lib/i18n/textsServer";
import { bindText } from "@/lib/i18n/siteText";
import { getServerLocale } from "@/lib/i18n/server";
import { getSiteMedia } from "@/lib/firebase/siteMediaServer";
import { getActiveCatalog } from "@/lib/firebase/catalogServer";
import { menuLine, priceLabel, productName } from "@/lib/catalog";
import { canOptimize } from "@/lib/imageHost";
import Icon from "@/components/ui/Icon";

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

// Re-render at most every 10 min so photo changes from the admin show up.
export const revalidate = 600;

export default async function HomePage() {
  const locale = await getServerLocale();
  // Los textos que el obrador cambió desde el panel, ya mezclados con los del
  // código. Se resuelve AQUÍ, en el servidor, y baja como prop a los
  // componentes cliente de esta página: así el HTML ya sale con el texto bueno
  // y el navegador no tiene que corregirlo después.
  const text = await siteTextData(locale);
  const { t } = bindText(text);
  const media = await getSiteMedia();
  // The carta comes from the real catalog, not from copy written by hand: that
  // is how the landing ended up advertising last season's prices. A product the
  // owner deactivates in the panel now disappears from here on its own.
  const products = await getActiveCatalog();
  return (
    <main>
      {/* NAV */}
      <nav
        style={{
          position: "sticky",
          top: 0,
          zIndex: 50,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          // El contenido de la barra se para donde se para el de las secciones,
          // o en un monitor ancho el logotipo se queda pegado al borde
          // izquierdo y el menú al derecho, sin relación con lo de abajo.
          padding: "16px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))",
          background: "rgb(var(--cream-rgb) / .95)",
          backdropFilter: "blur(8px)",
          borderBottom: "1px solid rgb(var(--ink-rgb) / .15)",
        }}
      >
        {/* logo-wordmark.png, not logo.png: the square original is 2001×2001
            with the mark occupying 20% of its height, so asking for 58px of box
            drew a 12px logo. Same fix AppHeader already had. Ratio 2.98:1; the
            .nav-logo class sizes it (smaller on a phone, where the row is
            tight). */}
        <a href="#hero" className="nav-logo" style={{ display: "flex", alignItems: "center" }}>
          <Image src="/logo-wordmark.png" alt="Not a Croissant™" width={125} height={42} priority style={{ display: "block", height: "100%", width: "auto" }} />
        </a>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 34,
            fontSize: 14,
            fontWeight: 600,
            letterSpacing: ".03em",
          }}
        >
          <a href="#story" className="nav-link">{t("landing.nav.story")}</a>
          <a href="#process" className="nav-link">{t("landing.nav.process")}</a>
          <a href="#order" className="nav-link">{t("landing.nav.order")}</a>
          <a href="#faq" className="nav-link">{t("landing.nav.faq")}</a>
          <LangToggle locale={locale} />
          <Link
            href="/app"
            className="btn btn-primary"
            style={{ padding: "12px 26px", fontSize: 14 }}
          >
            {t("landing.nav.orderOnline")}
          </Link>
        </div>
        {/* Renders nothing; underlines the link for the section you're reading. */}
        <ScrollSpy />
      </nav>

      {/* HERO */}
      <section
        id="hero"
        style={{
          position: "relative",
          minHeight: 680,
          display: "flex",
          alignItems: "center",
          overflow: "hidden",
        }}
      >
        {HERO_VIDEO ? (
          <video
            autoPlay
            muted
            loop
            playsInline
            poster={media.heroUrl}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
          >
            <source src={HERO_VIDEO} />
          </video>
        ) : (
          // The biggest element on the page, and until now it was a raw <img>
          // with no priority: the browser found it late and it painted late.
          <Photo src={media.heroUrl} alt="Medialuna" sizes="100vw" priority />
        )}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              // El lavado de izquierda a derecha, más una viñeta para que las
              // esquinas se asienten y el titular se apoye en algo en vez de
              // flotar.
              //
              // El tinte era rojizo (rgba(30,5,5)) y teñía de marrón la foto
              // entera: sobre ese marrón, cualquier acento cálido se leía como
              // naranja de comida rápida. Ahora es un negro cálido neutro, así
              // que la medialuna sale del color que de verdad tiene.
              "radial-gradient(120% 90% at 18% 50%, rgba(20,16,14,.30) 0%, rgba(20,16,14,0) 55%)," +
              "linear-gradient(90deg,rgba(20,16,14,.86) 0%,rgba(20,16,14,.56) 45%,rgba(20,16,14,.12) 100%)," +
              "radial-gradient(140% 120% at 50% 50%, rgba(20,16,14,0) 42%, rgba(20,16,14,.45) 100%)",
          }}
        />
        {/* El texto del héroe empieza donde empieza el logotipo de la barra, en
            vez de pegarse al borde de la pantalla en un monitor ancho. */}
        <div style={{ position: "relative", width: "100%", padding: "80px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", color: "var(--cream)" }}>
          <div style={{ maxWidth: 760 }}>
          <PreorderBadge text={text} />
          <h1 className="display" style={{ margin: 0, fontSize: "clamp(48px,9vw,92px)", lineHeight: 0.95, letterSpacing: "-.01em" }}>
            <Words text={t("landing.hero.title")} />
            <br />
            {/* El titular entero en crema, de un solo color.
                Iba en dos tonos, y con el botón principal ahora en rojo eran
                tres colores peleando en la misma pantalla. La fuerza de esta
                marca es la tipografía, no el contraste de dos cremas: una sola
                frase sólida, y el único punto de color es donde hay que
                pulsar. */}
            <Words
              text={t("landing.hero.better")}
              from={t("landing.hero.title").split(" ").length}
            />
          </h1>
          <p style={{ margin: "26px 0 0", fontSize: 20, lineHeight: 1.5, maxWidth: 440, color: "rgb(var(--cream-rgb) / .9)" }}>
            {t("landing.hero.subtitle")}
          </p>
          <div style={{ display: "flex", gap: 14, marginTop: 36, flexWrap: "wrap" }}>
            <Link
              href="/app"
              className="btn"
              // El botón principal en el rojo de horno y no en el color claro:
              // sobre una foto oscura, un botón claro se confunde con el texto
              // de al lado, y el único sitio donde se quiere pulsar tiene que
              // ser el que más grita.
              style={{ background: "var(--terracotta)", color: "var(--cream)", padding: "17px 34px", fontSize: 15, letterSpacing: ".04em" }}
            >
              {t("landing.hero.preorder")}
            </Link>
            <a
              href="#how"
              className="btn"
              style={{
                border: "1px solid rgb(var(--cream-rgb) / .6)",
                background: "transparent",
                color: "var(--cream)",
                padding: "17px 34px",
                fontSize: 15,
                fontWeight: 600,
                letterSpacing: ".04em",
              }}
            >
              {t("landing.hero.howItWorks")}
            </a>
          </div>
          </div>
        </div>
      </section>

      {/* STORY */}
      <Reveal as="section" id="story" className="two-col" style={{ padding: "100px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", borderBottom: "1px solid rgb(var(--ink-rgb) / .15)" }}>
        <div>
          <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 16 }}>
            {t("landing.story.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: 0, fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            {t("landing.story.title1")}
            <br />
            {t("landing.story.title2")}
          </h2>
          <p style={{ margin: "26px 0 0", fontSize: 17, lineHeight: 1.65, color: "rgb(var(--ink-rgb) / .8)", maxWidth: 480 }}>
            {t("landing.story.body")}
          </p>
        </div>
        <div className="nac-zoom" style={{ position: "relative", width: "100%", height: 520, borderRadius: 20 }}>
          <Photo src={media.storyUrl} alt="Medialuna detail" sizes="(min-width: 860px) 50vw, 100vw" />
        </div>
      </Reveal>

      {/* GALLERY — real photos uploaded from the admin ("Fotos de la página") */}
      {media.gallery.length > 0 && (
        <section id="gallery" style={{ padding: "90px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", borderBottom: "1px solid rgb(var(--ink-rgb) / .15)" }}>
          <Reveal>
            <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 10 }}>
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
        <div className="nac-zoom" style={{ position: "relative", width: "100%", height: 520, borderRadius: 20 }}>
          <Photo src={media.processUrl} alt="Dough being prepared" sizes="(min-width: 860px) 50vw, 100vw" />
        </div>
        <div>
          <div className="serif-italic" style={{ fontSize: 19, color: "var(--gold)", marginBottom: 16 }}>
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

      {/* ORDER */}
      <section id="order" style={{ padding: "100px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", background: "var(--cream-alt)" }}>
        <Reveal>
          <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 16 }}>
            {t("landing.order.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: "0 0 18px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            {t("landing.order.title")}
          </h2>
          <p style={{ margin: "0 0 56px", fontSize: 16, lineHeight: 1.6, maxWidth: 520, color: "rgb(var(--ink-rgb) / .75)" }}>
            {t("landing.order.body")}{" "}
            <span className="serif-italic">{t("landing.order.accent")}</span>{" "}
            <Link href="/app" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
              {t("landing.order.orderOnline")}
            </Link>
          </p>
        </Reveal>
        <div className="order-grid">
          {/* The carta. This used to sell a $30 dozen with a 30px system emoji —
              the 🥐 glyph the brand's own name exists to reject — while the real
              photo sat unused in p.imageUrl. Now it shows the medialuna, and
              falls back to the emoji only for a product with no photo yet. */}
          <Stagger style={{ display: "flex", flexDirection: "column", gap: 16 }} step={60}>
            {[
              ...products.map((p) => ({
                key: p.id,
                photo: p.imageUrl || "",
                emoji: p.emoji,
                title: productName(p, locale),
                sub: priceLabel(p, locale),
              })),
              // Delivery isn't a product, so it keeps its own copy and its icon.
              {
                key: "delivery",
                photo: "",
                icon: "truck" as const,
                emoji: "",
                title: t("landing.order.delivery.title"),
                sub: t("landing.order.delivery.sub"),
              },
            ].map((row) => (
              <div
                key={row.key}
                style={{
                  background: "var(--cream)",
                  borderRadius: 18,
                  padding: 20,
                  display: "flex",
                  gap: 18,
                  alignItems: "center",
                }}
              >
                <div className={`nac-carta-photo ${row.photo ? "nac-zoom" : "nac-photo-empty"}`}>
                  {row.photo ? (
                    <Photo src={row.photo} alt={row.title} sizes="76px" />
                  ) : (
                    "icon" in row && row.icon ? (
                    <Icon name={row.icon} size={30} />
                  ) : (
                    <span style={{ fontSize: 30 }}>{row.emoji}</span>
                  )
                  )}
                </div>
                {/* minWidth 0: a flex child won't shrink past its own content
                    either, and this text is what was making the row too wide. */}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 17 }}>{row.title}</div>
                  <div style={{ fontSize: 14, color: "rgb(var(--ink-rgb) / .7)", marginTop: 3 }}>{row.sub}</div>
                </div>
              </div>
            ))}
          </Stagger>
          <PreorderForm text={text} menu={products.map((p) => menuLine(p, locale))} />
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
            <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 16 }}>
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
              title: t("landing.how.card1.title"),
              body: t("landing.how.card1.body"),
            },
            {
              n: "02",
              title: t("landing.how.card2.title"),
              body: t("landing.how.card2.body"),
            },
            {
              n: "03",
              title: t("landing.how.card3.title"),
              body: t("landing.how.card3.body"),
            },
          ].map((c) => (
            <div
              key={c.n}
              style={{
                border: "1px solid rgb(var(--ink-rgb) / .2)",
                borderRadius: 20,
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

      {/* NEWSLETTER */}
      <Reveal as="section" style={{ padding: "90px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2))", textAlign: "center", borderBottom: "1px solid rgb(var(--ink-rgb) / .15)" }}>
        {/* The mascot's first appearance on the public page. The best asset the
            brand has, and until now nobody who arrived here ever saw it. */}
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 10 }}>
          <span className="nac-walk">
            <Mascot size={64} />
          </span>
        </div>
        <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 14 }}>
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
          <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 14 }}>
            {t("landing.faq.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: "0 0 40px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            {t("landing.faq.title")}
          </h2>
        </Reveal>
        <Faq text={text} menu={products.map((p) => menuLine(p, locale))} />
      </section>

      {/* FOOTER */}
      <footer style={{ background: "var(--maroon)", color: "var(--cream)", padding: "64px max(clamp(20px,5vw,56px), calc((100% - var(--page-max)) / 2)) 36px" }}>
        <div className="footer-grid">
          <div>
            {/* The cream cut. The footer is --maroon (#17120f) and the logo's
                own ink is #490000: a contrast ratio of 1.1:1, so until now the
                logo down here was a dark smudge on a dark background. */}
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
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "rgb(var(--cream-rgb) / .5)", marginBottom: 4 }}>
              {t("landing.footer.navigate")}
            </div>
            <a href="#story" style={{ color: "var(--cream)" }}>{t("landing.nav.story")}</a>
            <a href="#process" style={{ color: "var(--cream)" }}>{t("landing.nav.process")}</a>
            <a href="#order" style={{ color: "var(--cream)" }}>{t("landing.nav.order")}</a>
            <a href="#faq" style={{ color: "var(--cream)" }}>{t("landing.nav.faq")}</a>
          </div>
          <div className="tap-rows" style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "rgb(var(--cream-rgb) / .5)", marginBottom: 4 }}>
              {t("landing.footer.follow")}
            </div>
            <a href="https://instagram.com/notacroissantnyc" style={{ color: "var(--cream)" }}>@notacroissantnyc</a>
            <Link href="/app" style={{ color: "var(--gold)" }}>{t("landing.order.orderOnline")}</Link>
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
            color: "rgb(var(--cream-rgb) / .5)",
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

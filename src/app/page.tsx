import Link from "next/link";
import Faq from "@/components/Faq";
import NewsletterForm from "@/components/NewsletterForm";
import PreorderForm from "@/components/PreorderForm";
import PreorderBadge from "@/components/PreorderBadge";
import LangToggle from "@/components/LangToggle";
import { t } from "@/lib/i18n";
import { getServerLocale } from "@/lib/i18n/server";
import { getSiteMedia } from "@/lib/firebase/siteMediaServer";
import { getActiveCatalog } from "@/lib/firebase/catalogServer";
import { menuLine, priceLabel, productName } from "@/lib/catalog";

// Optional hero background video (mp4/webm URL). Falls back to the still image.
const HERO_VIDEO = process.env.NEXT_PUBLIC_HERO_VIDEO || "";

// Re-render at most every 10 min so photo changes from the admin show up.
export const revalidate = 600;

export default async function HomePage() {
  const locale = await getServerLocale();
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
          padding: "16px clamp(20px,5vw,56px)",
          background: "rgba(246,239,228,.95)",
          backdropFilter: "blur(8px)",
          borderBottom: "1px solid rgba(59,10,10,.15)",
        }}
      >
        <a href="#hero">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Not a Croissant™" style={{ height: 58, display: "block", margin: "-10px 0" }} />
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
          <a href="#story" className="nav-link">{t(locale, "landing.nav.story")}</a>
          <a href="#process" className="nav-link">{t(locale, "landing.nav.process")}</a>
          <a href="#order" className="nav-link">{t(locale, "landing.nav.order")}</a>
          <a href="#faq" className="nav-link">{t(locale, "landing.nav.faq")}</a>
          <LangToggle locale={locale} />
          <Link
            href="/app"
            className="btn btn-primary"
            style={{ padding: "12px 26px", fontSize: 14 }}
          >
            {t(locale, "landing.nav.orderOnline")}
          </Link>
        </div>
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
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={media.heroUrl}
            alt="Medialuna"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
          />
        )}
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "linear-gradient(90deg,rgba(30,5,5,.82) 0%,rgba(30,5,5,.55) 45%,rgba(30,5,5,.15) 100%)",
          }}
        />
        <div style={{ position: "relative", padding: "80px clamp(20px,5vw,56px)", maxWidth: 760, color: "var(--cream)" }}>
          <PreorderBadge locale={locale} />
          <h1 className="display" style={{ margin: 0, fontSize: "clamp(48px,9vw,92px)", lineHeight: 0.95, letterSpacing: "-.01em" }}>
            {t(locale, "landing.hero.title")}
            <br />
            <span style={{ color: "var(--gold)" }}>{t(locale, "landing.hero.better")}</span>
          </h1>
          <p style={{ margin: "26px 0 0", fontSize: 20, lineHeight: 1.5, maxWidth: 440, color: "rgba(246,239,228,.9)" }}>
            {t(locale, "landing.hero.subtitle")}
          </p>
          <div style={{ display: "flex", gap: 14, marginTop: 36, flexWrap: "wrap" }}>
            <Link
              href="/app"
              className="btn"
              style={{ background: "var(--gold)", color: "var(--maroon)", padding: "17px 34px", fontSize: 15, letterSpacing: ".04em" }}
            >
              {t(locale, "landing.hero.preorder")}
            </Link>
            <a
              href="#how"
              className="btn"
              style={{
                border: "1px solid rgba(246,239,228,.6)",
                background: "transparent",
                color: "var(--cream)",
                padding: "17px 34px",
                fontSize: 15,
                fontWeight: 600,
                letterSpacing: ".04em",
              }}
            >
              {t(locale, "landing.hero.howItWorks")}
            </a>
          </div>
        </div>
      </section>

      {/* STORY */}
      <section id="story" className="two-col" style={{ padding: "100px clamp(20px,5vw,56px)", borderBottom: "1px solid rgba(59,10,10,.15)" }}>
        <div>
          <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 16 }}>
            {t(locale, "landing.story.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: 0, fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            {t(locale, "landing.story.title1")}
            <br />
            {t(locale, "landing.story.title2")}
          </h2>
          <p style={{ margin: "26px 0 0", fontSize: 17, lineHeight: 1.65, color: "rgba(59,10,10,.8)", maxWidth: 480 }}>
            {t(locale, "landing.story.body")}
          </p>
          <div style={{ marginTop: 32 }}>
            <a
              href="https://instagram.com/notacroissantnyc"
              className="btn btn-primary"
              style={{ display: "inline-block", padding: "15px 30px", fontSize: 14, letterSpacing: ".04em" }}
            >
              {t(locale, "landing.story.cta")}
            </a>
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={media.storyUrl}
          alt="Medialuna detail"
          style={{ width: "100%", height: 520, objectFit: "cover", borderRadius: 20 }}
        />
      </section>

      {/* GALLERY — real photos uploaded from the admin ("Fotos de la página") */}
      {media.gallery.length > 0 && (
        <section id="gallery" style={{ padding: "90px clamp(20px,5vw,56px)", borderBottom: "1px solid rgba(59,10,10,.15)" }}>
          <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 10 }}>
            {t(locale, "landing.gallery.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: "0 0 34px", fontSize: "clamp(34px,5vw,50px)", lineHeight: 1 }}>
            {t(locale, "landing.gallery.title")}
          </h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))",
              gap: 14,
            }}
          >
            {media.gallery.map((url, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={url}
                src={url}
                alt={`Not a Croissant ${i + 1}`}
                loading="lazy"
                style={{ width: "100%", height: 280, objectFit: "cover", borderRadius: 18 }}
              />
            ))}
          </div>
        </section>
      )}

      {/* PROCESS */}
      <section id="process" className="two-col" style={{ padding: "100px clamp(20px,5vw,56px)", background: "var(--maroon)", color: "var(--cream)" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={media.processUrl}
          alt="Dough being prepared"
          style={{ width: "100%", height: 520, objectFit: "cover", borderRadius: 20 }}
        />
        <div>
          <div className="serif-italic" style={{ fontSize: 19, color: "var(--gold)", marginBottom: 16 }}>
            {t(locale, "landing.process.eyebrow")}
          </div>
          <h2 className="display" style={{ margin: 0, fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            {t(locale, "landing.process.title1")}
            <br />
            {t(locale, "landing.process.title2")}
          </h2>
          <p style={{ margin: "26px 0 0", fontSize: 17, lineHeight: 1.65, color: "rgba(246,239,228,.8)", maxWidth: 460 }}>
            {t(locale, "landing.process.body")}
          </p>
          <div style={{ display: "flex", gap: 44, marginTop: 40, flexWrap: "wrap" }}>
            {[
              ["72h", t(locale, "landing.process.stat1")],
              ["0", t(locale, "landing.process.stat2")],
              ["100%", t(locale, "landing.process.stat3")],
            ].map(([n, l]) => (
              <div key={l}>
                <div className="display" style={{ fontSize: 40, color: "var(--gold)" }}>{n}</div>
                <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: ".1em", textTransform: "uppercase", opacity: 0.75, marginTop: 4 }}>
                  {l}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* HOW TO ORDER */}
      <section id="how" style={{ padding: "100px clamp(20px,5vw,56px)", borderBottom: "1px solid rgba(59,10,10,.15)" }}>
        <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 16 }}>
          {t(locale, "landing.how.eyebrow")}
        </div>
        <h2 className="display" style={{ margin: "0 0 56px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
          {t(locale, "landing.how.title")}
        </h2>
        <div className="three-col">
          {[
            {
              n: "01",
              title: t(locale, "landing.how.card1.title"),
              body: t(locale, "landing.how.card1.body"),
            },
            {
              n: "02",
              title: t(locale, "landing.how.card2.title"),
              body: t(locale, "landing.how.card2.body"),
            },
            {
              n: "03",
              title: t(locale, "landing.how.card3.title"),
              body: t(locale, "landing.how.card3.body"),
            },
          ].map((c) => (
            <div
              key={c.n}
              style={{
                border: "1px solid rgba(59,10,10,.2)",
                borderRadius: 20,
                padding: 34,
                display: "flex",
                flexDirection: "column",
                gap: 14,
              }}
            >
              <div className="display" style={{ fontSize: 15, color: "var(--terracotta)" }}>{c.n}</div>
              <h3 style={{ margin: 0, fontSize: 21, fontWeight: 700 }}>{c.title}</h3>
              <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: "rgba(59,10,10,.75)" }}>{c.body}</p>
            </div>
          ))}
        </div>
        <div style={{ margin: "80px auto 0", maxWidth: 720, textAlign: "center" }}>
          <div className="serif-italic" style={{ fontSize: 30, lineHeight: 1.35, color: "var(--ink)" }}>
            {t(locale, "landing.how.quote")}
          </div>
          <div style={{ marginTop: 16, fontSize: 13, fontWeight: 600, letterSpacing: ".12em", textTransform: "uppercase", color: "rgba(59,10,10,.6)" }}>
            {t(locale, "landing.how.quoteAuthor")}
          </div>
        </div>
      </section>

      {/* ORDER */}
      <section id="order" style={{ padding: "100px clamp(20px,5vw,56px)", background: "var(--cream-alt)" }}>
        <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 16 }}>
          {t(locale, "landing.order.eyebrow")}
        </div>
        <h2 className="display" style={{ margin: "0 0 18px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
          {t(locale, "landing.order.title")}
        </h2>
        <p style={{ margin: "0 0 56px", fontSize: 16, lineHeight: 1.6, maxWidth: 520, color: "rgba(59,10,10,.75)" }}>
          {t(locale, "landing.order.body")}{" "}
          <span className="serif-italic">{t(locale, "landing.order.accent")}</span>{" "}
          <Link href="/app" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
            {t(locale, "landing.order.orderOnline")}
          </Link>
        </p>
        <div className="order-grid">
          {/* price list */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {[
              ...products.map((p) => [p.emoji, productName(p, locale), priceLabel(p, locale)] as const),
              // Delivery isn't a product, so it keeps its own copy.
              ["🚗", t(locale, "landing.order.delivery.title"), t(locale, "landing.order.delivery.sub")] as const,
            ].map(([emoji, title, sub]) => (
              <div
                key={title}
                style={{
                  background: "var(--cream)",
                  borderRadius: 18,
                  padding: 26,
                  display: "flex",
                  gap: 18,
                  alignItems: "center",
                }}
              >
                <span style={{ fontSize: 30 }}>{emoji}</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 17 }}>{title}</div>
                  <div style={{ fontSize: 14, color: "rgba(59,10,10,.7)", marginTop: 3 }}>{sub}</div>
                </div>
              </div>
            ))}
          </div>
          <PreorderForm locale={locale} menu={products.map((p) => menuLine(p, locale))} />
        </div>
      </section>

      {/* NEWSLETTER */}
      <section style={{ padding: "90px clamp(20px,5vw,56px)", textAlign: "center", borderBottom: "1px solid rgba(59,10,10,.15)" }}>
        <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 14 }}>
          {t(locale, "landing.news.eyebrow")}
        </div>
        <h2 className="display" style={{ margin: 0, fontSize: "clamp(34px,5vw,46px)", lineHeight: 1 }}>
          {t(locale, "landing.news.title")}
        </h2>
        <p style={{ margin: "20px auto 32px", maxWidth: 460, fontSize: 16, lineHeight: 1.6, color: "rgba(59,10,10,.75)" }}>
          {t(locale, "landing.news.body")}
        </p>
        <NewsletterForm locale={locale} />
        <p style={{ margin: "18px 0 0", fontSize: 12, color: "rgba(59,10,10,.5)" }}>
          {t(locale, "landing.news.disclaimer")}
        </p>
      </section>

      {/* FAQ */}
      <section id="faq" style={{ padding: "100px clamp(20px,5vw,56px)", maxWidth: 820, margin: "0 auto" }}>
        <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 14 }}>
          {t(locale, "landing.faq.eyebrow")}
        </div>
        <h2 className="display" style={{ margin: "0 0 40px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
          {t(locale, "landing.faq.title")}
        </h2>
        <Faq locale={locale} menu={products.map((p) => menuLine(p, locale))} />
      </section>

      {/* FOOTER */}
      <footer style={{ background: "var(--maroon)", color: "var(--cream)", padding: "64px clamp(20px,5vw,56px) 36px" }}>
        <div className="footer-grid">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="Not a Croissant™" style={{ height: 64, display: "block", margin: "0 0 18px -6px" }} />
            <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: "rgba(246,239,228,.7)" }}>
              {t(locale, "landing.footer.tagline1")}
              <br />
              {t(locale, "landing.footer.tagline2")}
            </p>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "rgba(246,239,228,.5)", marginBottom: 4 }}>
              {t(locale, "landing.footer.navigate")}
            </div>
            <a href="#story" style={{ color: "var(--cream)" }}>{t(locale, "landing.nav.story")}</a>
            <a href="#process" style={{ color: "var(--cream)" }}>{t(locale, "landing.nav.process")}</a>
            <a href="#order" style={{ color: "var(--cream)" }}>{t(locale, "landing.nav.order")}</a>
            <a href="#faq" style={{ color: "var(--cream)" }}>{t(locale, "landing.nav.faq")}</a>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "rgba(246,239,228,.5)", marginBottom: 4 }}>
              {t(locale, "landing.footer.follow")}
            </div>
            <a href="https://instagram.com/notacroissantnyc" style={{ color: "var(--cream)" }}>@notacroissantnyc</a>
            <Link href="/app" style={{ color: "var(--gold)" }}>{t(locale, "landing.order.orderOnline")}</Link>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: 52,
            paddingTop: 24,
            borderTop: "1px solid rgba(246,239,228,.15)",
            fontSize: 13,
            color: "rgba(246,239,228,.5)",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <span>{t(locale, "landing.footer.rights")}</span>
          <span style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <Link href="/terms" style={{ color: "rgba(246,239,228,.7)" }}>{t(locale, "landing.footer.terms")}</Link>
            <Link href="/privacy" style={{ color: "rgba(246,239,228,.7)" }}>{t(locale, "landing.footer.privacy")}</Link>
            <Link href="/refunds" style={{ color: "rgba(246,239,228,.7)" }}>{t(locale, "landing.footer.refunds")}</Link>
          </span>
        </div>
      </footer>
    </main>
  );
}

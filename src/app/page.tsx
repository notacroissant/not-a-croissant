import { HalfHint } from "@/components/ProductNotes";
import Link from "next/link";
import Image from "next/image";
import { PrivacyButton } from "@/components/FunnelPrivacy";
import Faq from "@/components/Faq";
import { NOT_WHATSAPP_DISPLAY, orderWhatsappLink } from "@/lib/whatsapp";
import NewsletterForm from "@/components/NewsletterForm";
import SpecialOrderDetails from "@/components/SpecialOrderDetails";
import { OrderEntry } from "@/components/OrderInformation";
import DeliveryPlan, { DeliveryServiceNotice } from "@/components/DeliveryPlan";
import PreorderBadge from "@/components/PreorderBadge";
import LandingNav from "@/components/LandingNav";
import ThanksgivingBanner from "@/components/ThanksgivingBanner";
import FrozenArtwork from "@/components/FrozenArtwork";
import Mascot from "@/components/Mascot";
import Reveal, { Stagger } from "@/components/ui/Reveal";
import { siteTextData } from "@/lib/i18n/textsServer";
import { bindText } from "@/lib/i18n/siteText";
import { getServerLocale } from "@/lib/i18n/server";
import { serviceSummary } from "@/lib/storefrontIdentity";
import { getPublicDelivery, getSiteMedia } from "@/lib/firebase/siteMediaServer";
import { getActiveCatalog } from "@/lib/firebase/catalogServer";
import { MIN_LEAD_HOURS, priceLabel, productName } from "@/lib/catalog";
import { MIN_DELIVERY_MEDIALUNAS } from "@/lib/deliveryMinimum";
import { canOptimize } from "@/lib/imageHost";
import Icon from "@/components/ui/Icon";
import { localeHref, productDescription } from "@/lib/seo";
import { productOrderHref } from "@/lib/productSelection";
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
    return <Image src={src} alt={alt} fill sizes={sizes} priority={priority} fetchPriority={priority ? "high" : undefined} className={className} style={{ objectFit: "cover" }} />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      className={className}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
    />
  );
}

// Optional hero background video (mp4/webm URL). Falls back to the still image.
const HERO_VIDEO = process.env.NEXT_PUBLIC_HERO_VIDEO || "";

// Real customer excerpts; translations follow the selected page language.
const CUSTOMER_TESTIMONIALS = [
  { id: "home", originalLanguage: "es", key: "landing.testimonials.home" },
  { id: "comfort", originalLanguage: "es", key: "landing.testimonials.comfort" },
  { id: "again", originalLanguage: "en", key: "landing.testimonials.again" },
] as const;

// Re-render at most every 10 min so photo changes from the admin show up.
export const revalidate = 600;

export default async function HomePage() {
  const locale = await getServerLocale();
  const [text, media, products, schedule] = await Promise.all([siteTextData(locale), getSiteMedia(), getActiveCatalog(), getPublicDelivery()]);
  const { t } = bindText(text);
  const es = locale === "es";
  const shopHref = localeHref("/app", locale);
  // The visual showcase leads with available photography; each group retains catalog order.
  const featuredProducts = [...products.filter(p => p.imageUrl), ...products.filter(p => !p.imageUrl)];
  const copy = es ? {
    handmade: "Hechas a mano en Nueva York",
    identity: "Tiene nombre propio. Medialuna.",
    explore: "Ver sabores y precios",
    choose: "Elegir esta variedad",
    noPhoto: "Fotografía próximamente",
    storyMore: "Conoce nuestra historia",
    closing: "Hazle un lugar a una medialuna.",
    closingBody: "Clásicas, rellenas o para hornear en casa. Elige las tuyas.",
    shopNote: "Compra como invitado. Sin crear una cuenta.",
    processNote: "El tiempo se nota en cada capa.",
  } : {
    handmade: "Handmade in New York",
    identity: "A name of its own. Medialuna.",
    explore: "See flavors & prices",
    choose: "Choose this variety",
    noPhoto: "Photograph coming soon",
    storyMore: "More of our story",
    closing: "Make room for a medialuna.",
    closingBody: "Classic, filled, or ready to bake at home. Find your kind.",
    shopNote: "Order as a guest. No account needed.",
    processNote: "Time goes into every layer.",
  };
  return (
    <main className="landing-page">
      <ThanksgivingBanner />
      <LandingNav text={text} />

      <section id="hero" tabIndex={-1} className="landing-hero">
        <div className="landing-hero-inner">
          <div className="landing-hero-copy">
            <span className="brand-eyebrow">NOT A CROISSANT™ · NEW YORK</span>
            <h1 className="display">
              <span>{t("landing.hero.title")}</span>
              <em className="landing-hero-punch">{t("landing.hero.better")}</em>
            </h1>
            <p>{t("landing.hero.subtitle")}</p>
            <div className="landing-hero-actions">
              <Link href={shopHref} className="btn btn-cream landing-order-cta">{es ? "PEDIR" : "ORDER"}<Icon name="arrowRight" size={23} /></Link>
              <a href="#variedades">{copy.explore}<Icon name="chevronDown" size={16} /></a>
            </div>
            <p className="landing-guest-note">{copy.shopNote}</p>
            <DeliveryServiceNotice locale={locale} link />
            <PreorderBadge text={text} />
          </div>
          <div className="landing-hero-visual">
            <div className="landing-hero-photo">
              {HERO_VIDEO ? <video autoPlay muted loop playsInline poster={media.heroUrl}><source src={HERO_VIDEO} /></video> :
                <Photo src={media.heroUrl} alt={es ? "Medialuna artesanal de NOT, hecha en Nueva York" : "A handmade NOT medialuna, made in New York"} sizes="(min-width: 861px) 48vw, 100vw" priority />}
            </div>
            <div className="landing-photo-seal" aria-label={es ? "72 horas de elaboración" : "72 hours in the making"}>
              <span>72<span className="landing-seal-unit">h</span></span>
              <small>{es ? "HECHAS A MANO" : "MADE BY HAND"}</small>
            </div>
            <span className="landing-photo-caption">{copy.identity}</span>
          </div>
        </div>
        <div className="landing-brand-strip" role="group" aria-label={es ? "Nuestra elaboración" : "Our craft"}>
          <div className="landing-brand-strip-inner">
            <span className="landing-brand-claim">{copy.handmade}</span>
            <Image className="landing-brand-mark" src="/brand-medialuna.svg" width={36} height={28} alt="" aria-hidden="true" unoptimized />
            <span className="landing-brand-claim">{es ? "72 horas de elaboración" : "72 hours in the making"}</span>
            <Image className="landing-brand-mark landing-brand-mark--last" src="/brand-medialuna.svg" width={36} height={28} alt="" aria-hidden="true" unoptimized />
            <span className="landing-brand-signature">NOT A CROISSANT.</span>
          </div>
        </div>
      </section>

      <section id="order" className="landing-section landing-menu-section" aria-labelledby="landing-menu-title">
        <div className="landing-section-heading">
          <div>
            <div className="brand-eyebrow">{t("landing.order.eyebrow")}</div>
            <h2 id="landing-menu-title" className="display">{t("ordering.menuTitle")}</h2>
          </div>
          <Link href={shopHref} className="landing-text-link">{t("ordering.cta")}<Icon name="arrowRight" size={21} /></Link>
        </div>
        <DeliveryPlan locale={locale} />
        <div id="variedades" className="landing-product-grid" tabIndex={-1}>
          {featuredProducts.map((product, i) => (
            <Link className="landing-product" href={productOrderHref(product.id, locale)} key={product.id}>
              <div className={`landing-product-image${product.imageUrl ? "" : " is-placeholder"}`}>
                {product.imageUrl
                  ? <Photo src={product.imageUrl} alt={productName(product, locale)} sizes="(max-width: 600px) 46vw, (max-width: 960px) 44vw, 30vw" />
                  : product.id === "cz" ? <FrozenArtwork locale={locale} />
                  : <div className="landing-product-placeholder"><Mascot size={104} title="" /><span>{copy.noPhoto}</span></div>}
                <span className="landing-product-index" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              </div>
              <div className="landing-product-copy">
                <h3>{productName(product, locale)}</h3>
                <p className="landing-product-price">{priceLabel(product, locale)}</p>
                <HalfHint product={product} locale={locale} className="landing-half-hint" />
                <p className="landing-product-description">{productDescription(product, locale)}</p>
                <span className="landing-product-action">{copy.choose}<Icon name="arrowRight" size={18} /></span>
              </div>
            </Link>
          ))}
        </div>
        <div className="landing-order-help">
          <div id="how" className="landing-how">
            <div className="brand-eyebrow">{t("landing.how.eyebrow")}</div>
            <h2 className="display">{t("landing.how.title")}</h2>
            <ol className="landing-steps">
              {[
                { title: t("ordering.step1Title"), body: t("ordering.step1Body", { minimum: MIN_DELIVERY_MEDIALUNAS }) },
                { title: t("ordering.step2Title"), body: t("ordering.step2Body", { hours: MIN_LEAD_HOURS }) },
                { title: t("ordering.step3Title"), body: t("ordering.step3Body") },
              ].map((step, i) => <li key={step.title}><span aria-hidden="true">0{i + 1}</span><div><h3>{step.title}</h3><p>{step.body}</p></div></li>)}
            </ol>
          </div>
          <div className="landing-order-information">
            <OrderEntry locale={locale} />
            <SpecialOrderDetails label={t("ordering.specialTitle")} text={text} menu={products.map((p) => productName(p, locale))} />
          </div>
        </div>
      </section>

      <Reveal as="section" id="process" className="landing-section landing-process">
        <div className="landing-process-image nac-zoom"><Photo src={media.processUrl} alt={es ? "Preparación de la masa de nuestras medialunas" : "Preparing the dough for our medialunas"} sizes="(min-width: 861px) 45vw, 100vw" /></div>
        <div className="landing-process-copy">
          <div className="brand-eyebrow">{t("landing.process.eyebrow")}</div>
          <h2 className="display">{t("landing.process.title1")}<br /><span>{t("landing.process.title2")}</span></h2>
          <p className="landing-editorial-line">{copy.processNote}</p>
          <p>{t("landing.process.body")}</p>
          <dl className="landing-process-facts">
            <div><dt>72h</dt><dd>{t("landing.process.stat1")}</dd></div>
            <div><dt>0</dt><dd>{t("landing.process.stat2")}</dd></div>
            <div><dt>100%</dt><dd>{t("landing.process.stat3")}</dd></div>
          </dl>
          <Link href={shopHref} className="landing-text-link">{t("ordering.cta")}<Icon name="arrowRight" size={20} /></Link>
        </div>
      </Reveal>

      <section id="testimonials" className="landing-section landing-testimonials" aria-labelledby="testimonials-title">
        <h2 id="testimonials-title" className="brand-eyebrow">{t("landing.testimonials.title")}</h2>
        <div className="landing-testimonials-quotes">
          {CUSTOMER_TESTIMONIALS.map((review) => (
            <figure className="landing-testimonial" key={review.id}>
              <blockquote className="serif-italic" lang={locale}><p>“{t(review.key)}”</p></blockquote>
              <figcaption>{t("landing.testimonials.source")}{review.originalLanguage !== locale && <span className="landing-testimonial-translation">{t("landing.testimonials.translated")}</span>}</figcaption>
            </figure>
          ))}
        </div>
        <a className="landing-text-link" href="https://www.instagram.com/notacroissantnyc/" target="_blank" rel="noopener noreferrer">{t("landing.testimonials.instagram")}<Icon name="arrowRight" size={18} /></a>
      </section>

      <Reveal as="section" id="story" className="landing-section landing-story">
        <div className="landing-story-copy">
          <div className="brand-eyebrow">{t("landing.story.eyebrow")}</div>
          <h2 className="display">{t("landing.story.title1")}<br />{t("landing.story.title2")}</h2>
          <p>{t("landing.story.origin")}</p>
          <details className="landing-story-more">
            <summary>{copy.storyMore}<Icon name="plus" size={18} /></summary>
            <p>{t("landing.story.body2")}</p><p>{t("landing.story.body3")}</p>
          </details>
        </div>
        <div className="landing-story-image nac-zoom"><Photo src={media.storyUrl} alt={es ? "Detalle de una medialuna de NOT" : "A closer look at a NOT medialuna"} sizes="(min-width: 861px) 45vw, 100vw" /></div>
      </Reveal>

      {media.gallery.length > 0 && <section id="gallery" className="landing-section landing-gallery">
        <div className="brand-eyebrow">{t("landing.gallery.eyebrow")}</div>
        <h2 className="display">{t("landing.gallery.title")}</h2>
        <Stagger className="landing-gallery-grid">{media.gallery.map((url, i) => <div key={url} className="nac-zoom"><Photo src={url} alt={`Not a Croissant ${i + 1}`} sizes="(min-width: 900px) 30vw, 90vw" /></div>)}</Stagger>
      </section>}

      <section id="faq" className="landing-section landing-faq-section" aria-labelledby="landing-faq-title">
        <div className="landing-faq-layout">
          <div className="landing-faq-heading"><div className="brand-eyebrow">{t("landing.faq.eyebrow")}</div><h2 id="landing-faq-title" className="display landing-faq-title">{t("landing.faq.title")}</h2></div>
          <div className="landing-faq-list"><Faq text={text} service={serviceSummary(locale, schedule)} /></div>
        </div>
      </section>

      <section className="landing-section landing-newsletter">
        <div><div className="brand-eyebrow">{t("landing.news.eyebrow")}</div><h2 className="display">{t("landing.news.title")}</h2><p>{t("landing.news.body")}</p></div>
        <div><NewsletterForm text={text} /><p className="landing-news-disclaimer">{t("landing.news.disclaimer")}</p></div>
      </section>

      <section className="landing-section landing-closing">
        <div className="landing-closing-mascot" aria-hidden="true"><Mascot size={144} title="" /></div>
        <div><h2 className="display">{copy.closing}</h2><p>{copy.closingBody}</p></div>
        <Link href={shopHref} className="btn btn-cream landing-order-cta">{es ? "PEDIR" : "ORDER"}<Icon name="arrowRight" size={23} /></Link>
      </section>

      <footer className="landing-footer">
        <div className="landing-footer-main">
          <div><Image src="/logo-wordmark-cream.svg" unoptimized alt="Not a Croissant™" width={180} height={60} /><p>{t("landing.footer.tagline1")}<br />{t("landing.footer.tagline2")}</p></div>
          <div className="landing-footer-links"><span className="brand-eyebrow">{t("landing.footer.navigate")}</span><a href="#story">{t("landing.nav.story")}</a><a href="#process">{t("landing.nav.process")}</a><Link href={shopHref}>{t("landing.nav.order")}</Link><a href="#faq">{t("landing.nav.faq")}</a></div>
          <div className="landing-footer-links">
            <span className="brand-eyebrow">{t("landing.footer.follow")}</span>
            <a href="https://instagram.com/notacroissantnyc">@notacroissantnyc</a>
            <a href={orderWhatsappLink("", locale)} rel="noopener noreferrer" style={{ minHeight: 44 }}>WhatsApp · {NOT_WHATSAPP_DISPLAY}</a>
            <Link href={shopHref}>{t("ordering.cta")}</Link>
          </div>
        </div>
        <div className="landing-footer-legal"><span>{t("landing.footer.rights")}</span><div><Link href="/terms">{t("landing.footer.terms")}</Link><Link href="/privacy">{t("landing.footer.privacy")}</Link><PrivacyButton en={locale === "en"} footer /><Link href="/refunds">{t("landing.footer.refunds")}</Link></div></div>
      </footer>
    </main>
  );
}

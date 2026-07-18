import Link from "next/link";
import Faq from "@/components/Faq";
import NewsletterForm from "@/components/NewsletterForm";
import PreorderForm from "@/components/PreorderForm";

const PREORDERS_OPEN = true;
// Optional hero background video (mp4/webm URL). Falls back to the still image.
const HERO_VIDEO = process.env.NEXT_PUBLIC_HERO_VIDEO || "";

export default function HomePage() {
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
          <a href="#story" className="nav-link">Our Story</a>
          <a href="#process" className="nav-link">Process</a>
          <a href="#order" className="nav-link">Order</a>
          <a href="#faq" className="nav-link">FAQ</a>
          <Link
            href="/app"
            className="btn btn-primary"
            style={{ padding: "12px 26px", fontSize: 14 }}
          >
            Order online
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
            poster="https://www.notacroissant.com/hero.jpg"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
          >
            <source src={HERO_VIDEO} />
          </video>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src="https://www.notacroissant.com/hero.jpg"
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
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              border: "1px solid rgba(246,239,228,.5)",
              borderRadius: 999,
              padding: "8px 18px",
              fontSize: 13,
              fontWeight: 600,
              letterSpacing: ".12em",
              textTransform: "uppercase",
              marginBottom: 28,
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                background: PREORDERS_OPEN ? "#7FD98A" : "var(--gold)",
              }}
            />
            {PREORDERS_OPEN ? "Pre-orders open" : "Pre-orders paused"}
          </div>
          <h1 className="display" style={{ margin: 0, fontSize: "clamp(48px,9vw,92px)", lineHeight: 0.95, letterSpacing: "-.01em" }}>
            Not a croissant.
            <br />
            <span style={{ color: "var(--gold)" }}>Better.</span>
          </h1>
          <p style={{ margin: "26px 0 0", fontSize: 20, lineHeight: 1.5, maxWidth: 440, color: "rgba(246,239,228,.9)" }}>
            Our own medialuna, made in New York.
          </p>
          <div style={{ display: "flex", gap: 14, marginTop: 36, flexWrap: "wrap" }}>
            <Link
              href="/app"
              className="btn"
              style={{ background: "var(--gold)", color: "var(--maroon)", padding: "17px 34px", fontSize: 15, letterSpacing: ".04em" }}
            >
              Pre-order now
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
              How it works
            </a>
          </div>
        </div>
      </section>

      {/* STORY */}
      <section id="story" className="two-col" style={{ padding: "100px clamp(20px,5vw,56px)", borderBottom: "1px solid rgba(59,10,10,.15)" }}>
        <div>
          <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 16 }}>
            What is a Medialuna?
          </div>
          <h2 className="display" style={{ margin: 0, fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            Different.
            <br />
            On purpose.
          </h2>
          <p style={{ margin: "26px 0 0", fontSize: 17, lineHeight: 1.65, color: "rgba(59,10,10,.8)", maxWidth: 480 }}>
            Flakier than a croissant. Lighter than a brioche. A little sweet, a little addictive. The medialuna is its own thing — and so are we. Our recipe, made from scratch in New York. No shortcuts. No exceptions.
          </p>
          <div style={{ marginTop: 32 }}>
            <a
              href="https://instagram.com/notacroissantnyc"
              className="btn btn-primary"
              style={{ display: "inline-block", padding: "15px 30px", fontSize: 14, letterSpacing: ".04em" }}
            >
              Pre-order via DM
            </a>
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="https://www.notacroissant.com/detail.jpg"
          alt="Medialuna detail"
          style={{ width: "100%", height: 520, objectFit: "cover", borderRadius: 20 }}
        />
      </section>

      {/* PROCESS */}
      <section id="process" className="two-col" style={{ padding: "100px clamp(20px,5vw,56px)", background: "var(--maroon)", color: "var(--cream)" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="https://www.notacroissant.com/process.JPEG"
          alt="Dough being prepared"
          style={{ width: "100%", height: 520, objectFit: "cover", borderRadius: 20 }}
        />
        <div>
          <div className="serif-italic" style={{ fontSize: 19, color: "var(--gold)", marginBottom: 16 }}>
            The Process
          </div>
          <h2 className="display" style={{ margin: 0, fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
            72 hours.
            <br />
            By hand.
          </h2>
          <p style={{ margin: "26px 0 0", fontSize: 17, lineHeight: 1.65, color: "rgba(246,239,228,.8)", maxWidth: 460 }}>
            Every medialuna takes 72 hours. Folded, proofed, and finished our way — from scratch, every time.
          </p>
          <div style={{ display: "flex", gap: 44, marginTop: 40, flexWrap: "wrap" }}>
            {[
              ["72h", "By hand"],
              ["0", "Shortcuts"],
              ["100%", "Scratch"],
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
          How to order / Cómo ordenar
        </div>
        <h2 className="display" style={{ margin: "0 0 56px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
          Simple. Personal.
        </h2>
        <div className="three-col">
          {[
            {
              n: "01",
              en: "Order online or via DM",
              es: "Ordená por la web o por DM",
              pEn: "Create an account and order right here, or DM us on Instagram @notacroissantnyc. Tell us what you want, how many, and your preferred date.",
              pEs: "Creá una cuenta y ordená acá, o mandanos un DM en Instagram. Decinos qué querés, cuántos, y la fecha que preferís.",
            },
            {
              n: "02",
              en: "We confirm & get to work",
              es: "Confirmamos y nos ponemos a trabajar",
              pEn: "We'll confirm your order personally — usually within a few hours. Every medialuna is made fresh from scratch. Allow at least 72 hours.",
              pEs: "Te confirmamos el pedido personalmente, generalmente en pocas horas. Cada medialuna se hace desde cero. Necesitamos al menos 72 horas.",
            },
            {
              n: "03",
              en: "Pickup or delivery",
              es: "Retiro o envío",
              pEn: "Pick up in NYC at a confirmed location. Delivery available depending on your date and order size — we'll confirm when we reach out.",
              pEs: "Retirás en NYC en un punto confirmado. Delivery disponible según la fecha y la cantidad del pedido — te lo confirmamos al coordinar.",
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
              <h3 style={{ margin: 0, fontSize: 21, fontWeight: 700 }}>{c.en}</h3>
              <div className="serif-italic" style={{ fontSize: 16, color: "var(--terracotta)" }}>{c.es}</div>
              <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: "rgba(59,10,10,.75)" }}>{c.pEn}</p>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: "rgba(59,10,10,.55)", fontStyle: "italic" }}>{c.pEs}</p>
            </div>
          ))}
        </div>
        <div style={{ margin: "80px auto 0", maxWidth: 720, textAlign: "center" }}>
          <div className="serif-italic" style={{ fontSize: 30, lineHeight: 1.35, color: "var(--ink)" }}>
            &ldquo;I&apos;ve had a lot of pastries. This one made me stop talking mid-bite.&rdquo;
          </div>
          <div style={{ marginTop: 16, fontSize: 13, fontWeight: 600, letterSpacing: ".12em", textTransform: "uppercase", color: "rgba(59,10,10,.6)" }}>
            Early taster — Brooklyn, NY
          </div>
        </div>
      </section>

      {/* ORDER */}
      <section id="order" style={{ padding: "100px clamp(20px,5vw,56px)", background: "var(--cream-alt)" }}>
        <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 16 }}>
          Place your order / Hacé tu pedido
        </div>
        <h2 className="display" style={{ margin: "0 0 18px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
          Want one? Let&apos;s talk.
        </h2>
        <p style={{ margin: "0 0 56px", fontSize: 16, lineHeight: 1.6, maxWidth: 520, color: "rgba(59,10,10,.75)" }}>
          Order online for instant checkout, or pre-order and we&apos;ll confirm personally.{" "}
          <span className="serif-italic">Sin intermediarios.</span>{" "}
          <Link href="/app" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
            Order online →
          </Link>
        </p>
        <div className="order-grid">
          {/* price list */}
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {[
              ["🥐", "Clásicas / Classic", "Fresh $25/doz · Frozen $20/doz"],
              ["🍫", "Rellenas dulce de leche", "$4/unit · $42/dozen"],
              ["🧀", "Rellenas jamón & queso / Ham & cheese", "$4/unit · $42/dozen"],
              ["🚗", "Delivery / Envío", "Subject to date & quantity / Según fecha y cantidad"],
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
          <PreorderForm />
        </div>
      </section>

      {/* NEWSLETTER */}
      <section style={{ padding: "90px clamp(20px,5vw,56px)", textAlign: "center", borderBottom: "1px solid rgba(59,10,10,.15)" }}>
        <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 14 }}>
          Stay in the loop
        </div>
        <h2 className="display" style={{ margin: 0, fontSize: "clamp(34px,5vw,46px)", lineHeight: 1 }}>
          Regular orders. Coming soon.
        </h2>
        <p style={{ margin: "20px auto 32px", maxWidth: 460, fontSize: 16, lineHeight: 1.6, color: "rgba(59,10,10,.75)" }}>
          We&apos;re moving toward weekly batches and delivery. Be the first to know — no spam, just medialunas.
        </p>
        <NewsletterForm />
        <p style={{ margin: "18px 0 0", fontSize: 12, color: "rgba(59,10,10,.5)" }}>
          By subscribing you agree to receive marketing emails. You can unsubscribe at any time.
        </p>
      </section>

      {/* FAQ */}
      <section id="faq" style={{ padding: "100px clamp(20px,5vw,56px)", maxWidth: 820, margin: "0 auto" }}>
        <div className="serif-italic" style={{ fontSize: 19, color: "var(--terracotta)", marginBottom: 14 }}>
          Questions / Preguntas
        </div>
        <h2 className="display" style={{ margin: "0 0 40px", fontSize: "clamp(40px,6vw,58px)", lineHeight: 1 }}>
          FAQ
        </h2>
        <Faq />
      </section>

      {/* FOOTER */}
      <footer style={{ background: "var(--maroon)", color: "var(--cream)", padding: "64px clamp(20px,5vw,56px) 36px" }}>
        <div className="footer-grid">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="Not a Croissant™" style={{ height: 64, display: "block", margin: "0 0 18px -6px" }} />
            <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: "rgba(246,239,228,.7)" }}>
              Medialunas, made in New York.
              <br />
              72 hours. By hand. No shortcuts.
            </p>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "rgba(246,239,228,.5)", marginBottom: 4 }}>
              Navigate
            </div>
            <a href="#story" style={{ color: "var(--cream)" }}>Our Story</a>
            <a href="#process" style={{ color: "var(--cream)" }}>Process</a>
            <a href="#order" style={{ color: "var(--cream)" }}>Order</a>
            <a href="#faq" style={{ color: "var(--cream)" }}>FAQ</a>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: "rgba(246,239,228,.5)", marginBottom: 4 }}>
              Follow us
            </div>
            <a href="https://instagram.com/notacroissantnyc" style={{ color: "var(--cream)" }}>@notacroissantnyc</a>
            <Link href="/app" style={{ color: "var(--gold)" }}>Order online →</Link>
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
          <span>© 2026 Not a Croissant™ · New York</span>
          <span>Made with love in NYC 🥐</span>
        </div>
      </footer>
    </main>
  );
}

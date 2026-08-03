import type { Metadata } from "next";
import LegalPage, { LH, LP } from "@/components/LegalPage";
import { t } from "@/lib/i18n";
import { getServerLocale } from "@/lib/i18n/server";

export const metadata: Metadata = {
  title: "Términos y condiciones · Not a Croissant",
  description: "Términos y condiciones de uso y compra en Not a Croissant.",
};

export default async function TermsPage() {
  const locale = await getServerLocale();
  return (
    <LegalPage locale={locale} title={t(locale, "terms.title")} updated={t(locale, "legal.updatedDate")}>
      <LP>{t(locale, "terms.intro")}</LP>

      <LH>{t(locale, "terms.who.h")}</LH>
      <LP>{t(locale, "terms.who.p")}</LP>

      <LH>{t(locale, "terms.orders.h")}</LH>
      <LP>
        {t(locale, "terms.orders.p1a")} <em>NAC-XXXXXX</em>{t(locale, "terms.orders.p1b")}{" "}
        <strong>{t(locale, "terms.orders.p1strong")}</strong>{t(locale, "terms.orders.p1c")}
      </LP>
      <LP>{t(locale, "terms.orders.p2")}</LP>

      <LH>{t(locale, "terms.pay.h")}</LH>
      <LP>{t(locale, "terms.pay.p1")}</LP>
      <LP>
        <strong>{t(locale, "terms.pay.cardLabel")}</strong> {t(locale, "terms.pay.cardBody")}
        <br />
        <strong>{t(locale, "terms.pay.zelleLabel")}</strong> {t(locale, "terms.pay.zelleBody")}
      </LP>

      <LH>{t(locale, "terms.fulfill.h")}</LH>
      <LP>
        <strong>{t(locale, "terms.fulfill.pickupLabel")}</strong> {t(locale, "terms.fulfill.pickupBody")}
        <br />
        <strong>{t(locale, "terms.fulfill.deliveryLabel")}</strong> {t(locale, "terms.fulfill.deliveryBody1")}{" "}
        <strong>{t(locale, "terms.fulfill.deliveryStrong")}</strong>{t(locale, "terms.fulfill.deliveryBody2")}
      </LP>

      <LH>{t(locale, "terms.cancel.h")}</LH>
      <LP>
        {t(locale, "terms.cancel.p1")}{" "}
        <a href="/refunds" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          {t(locale, "terms.cancel.link")}
        </a>{" "}
        {t(locale, "terms.cancel.p2")}
      </LP>

      <LH>{t(locale, "terms.allergens.h")}</LH>
      <LP>
        {t(locale, "terms.allergens.p1")} <strong>{t(locale, "terms.allergens.strong1")}</strong>{" "}
        {t(locale, "terms.allergens.p2")} <strong>{t(locale, "terms.allergens.strong2")}</strong>{" "}
        {t(locale, "terms.allergens.p3")}
      </LP>

      <LH>{t(locale, "terms.use.h")}</LH>
      <LP>{t(locale, "terms.use.p")}</LP>

      <LH>{t(locale, "terms.liability.h")}</LH>
      <LP>{t(locale, "terms.liability.p")}</LP>

      <LH>{t(locale, "terms.changes.h")}</LH>
      <LP>{t(locale, "terms.changes.p")}</LP>

      <LH>{t(locale, "legal.contact.h")}</LH>
      <LP>
        {t(locale, "terms.contact.lead")}{" "}
        <a href="https://instagram.com/notacroissantnyc" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          @notacroissantnyc
        </a>{" "}
        {t(locale, "legal.contact.mid")}{" "}
        <a href="mailto:hola@notacroissant.com" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          hola@notacroissant.com
        </a>
        .
      </LP>
    </LegalPage>
  );
}

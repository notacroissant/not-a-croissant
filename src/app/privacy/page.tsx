import type { Metadata } from "next";
import LegalPage, { LH, LP } from "@/components/LegalPage";
import { t } from "@/lib/i18n";
import { getServerLocale } from "@/lib/i18n/server";

export const metadata: Metadata = {
  title: "Política de privacidad · Not a Croissant",
  description: "Cómo Not a Croissant recopila, usa y protege tus datos.",
};

export default async function PrivacyPage() {
  const locale = await getServerLocale();
  return (
    <LegalPage locale={locale} title={t(locale, "privacy.title")} updated={t(locale, "legal.updatedDate")}>
      <LP>{t(locale, "privacy.intro")}</LP>

      <LH>{t(locale, "privacy.collect.h")}</LH>
      <LP>
        <strong>{t(locale, "privacy.collect.accountLabel")}</strong> {t(locale, "privacy.collect.accountBody")}
        <br />
        <strong>{t(locale, "privacy.collect.ordersLabel")}</strong> {t(locale, "privacy.collect.ordersBody")}
        <br />
        <strong>{t(locale, "privacy.collect.deliveryLabel")}</strong> {t(locale, "privacy.collect.deliveryBody")}
        <br />
        <strong>{t(locale, "privacy.collect.payLabel")}</strong> {t(locale, "privacy.collect.payBody")}
      </LP>

      <LH>{t(locale, "privacy.use.h")}</LH>
      <LP>{t(locale, "privacy.use.p")}</LP>

      <LH>{t(locale, "privacy.share.h")}</LH>
      <LP>{t(locale, "privacy.share.p1")}</LP>
      <LP>
        <strong>{t(locale, "privacy.share.firebaseLabel")}</strong> {t(locale, "privacy.share.firebaseBody")}
        <br />
        <strong>{t(locale, "privacy.share.stripeLabel")}</strong> {t(locale, "privacy.share.stripeBody")}
        <br />
        <strong>{t(locale, "privacy.share.resendLabel")}</strong> {t(locale, "privacy.share.resendBody")}
        <br />
        <strong>{t(locale, "privacy.share.vercelLabel")}</strong> {t(locale, "privacy.share.vercelBody")}
      </LP>
      <LP>{t(locale, "privacy.share.p2")}</LP>

      <LH>{t(locale, "privacy.retention.h")}</LH>
      <LP>{t(locale, "privacy.retention.p")}</LP>

      <LH>{t(locale, "privacy.security.h")}</LH>
      <LP>{t(locale, "privacy.security.p")}</LP>

      <LH>{t(locale, "privacy.rights.h")}</LH>
      <LP>{t(locale, "privacy.rights.p")}</LP>

      <LH>{t(locale, "privacy.minors.h")}</LH>
      <LP>{t(locale, "privacy.minors.p")}</LP>

      <LH>{t(locale, "legal.contact.h")}</LH>
      <LP>
        {t(locale, "privacy.contact.lead")}{" "}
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

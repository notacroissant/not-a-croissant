import { NOT_WHATSAPP_DISPLAY, orderWhatsappLink } from "@/lib/whatsapp";
import type { Metadata } from "next";
import LegalPage, { LH, LP } from "@/components/LegalPage";
import { t } from "@/lib/i18n";
import { getServerLocale } from "@/lib/i18n/server";

export const metadata: Metadata = {
  title: "Política de reembolsos · Not a Croissant",
  description: "Política de cancelaciones y reembolsos de Not a Croissant.",
};

export default async function RefundsPage() {
  const locale = await getServerLocale();
  return (
    <LegalPage locale={locale} title={t(locale, "refunds.title")} updated={t(locale, "legal.updatedDate")}>
      <LP>{t(locale, "refunds.intro")}</LP>

      <LH>{t(locale, "refunds.beforeBaking.h")}</LH>
      <LP>
        {t(locale, "refunds.beforeBaking.p1")} <strong>{t(locale, "refunds.beforeBaking.strong")}</strong>{" "}
        {t(locale, "refunds.beforeBaking.p2")}
      </LP>

      <LH>{t(locale, "refunds.afterDate.h")}</LH>
      <LP>
        {t(locale, "refunds.afterDate.p1")} <strong>{t(locale, "refunds.afterDate.strong")}</strong>{" "}
        {t(locale, "refunds.afterDate.p2")}
      </LP>

      <LH>{t(locale, "refunds.deliveryHolds.h")}</LH>
      <LP>{t(locale, "refunds.deliveryHolds.p")}</LP>

      <LH>{t(locale, "refunds.issues.h")}</LH>
      <LP>
        {t(locale, "refunds.issues.p1")} <strong>{t(locale, "refunds.issues.strong")}</strong>{" "}
        {t(locale, "refunds.issues.p2")}
      </LP>

      <LH>{t(locale, "refunds.howProcessed.h")}</LH>
      <LP>
        {t(locale, "refunds.howProcessed.intro")}
        <br />
        <strong>{t(locale, "refunds.howProcessed.cardLabel")}</strong> {t(locale, "refunds.howProcessed.cardBody")}
        <br />
        <strong>{t(locale, "refunds.howProcessed.zelleLabel")}</strong> {t(locale, "refunds.howProcessed.zelleBody")}
      </LP>

      <LH>{t(locale, "refunds.nonRefundable.h")}</LH>
      <LP>{t(locale, "refunds.nonRefundable.p")}</LP>

      <LH>{t(locale, "legal.contact.h")}</LH>
      <LP>
        {t(locale, "refunds.contact.lead")}{" "}
        <a href="https://instagram.com/notacroissantnyc" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          @notacroissantnyc
        </a>{" "}
        {t(locale, "legal.contact.mid")}{" "}
        <a href="mailto:orders@notacroissant.com" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
          orders@notacroissant.com
        </a>{" "}
        {t(locale, "refunds.contact.tail")}
      </LP>
      <LP><a href={orderWhatsappLink("", locale)} rel="noopener noreferrer" style={{ color: "var(--terracotta)", fontWeight: 700 }}>
        WhatsApp · {NOT_WHATSAPP_DISPLAY}
      </a></LP>
    </LegalPage>
  );
}


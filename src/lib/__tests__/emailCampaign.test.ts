import { describe, expect, it } from "vitest";
import { campaignScheduledTime, emptyCampaignContent, normalizeCampaignContent, validateCampaignForSend } from "../emailCampaign";
import { emailRetryAllowed, EMAIL_RETRY_WINDOW_MS } from "../emailDeliveryPolicy";

const content = () => ({ es: { subject: "Horneada", message: "Medialunas de esta semana", ctaLabel: "Pedir", ctaUrl: "https://www.notacroissant.com/app" }, en: { subject: "Fresh batch", message: "This week's medialunas", ctaLabel: "Order", ctaUrl: "https://www.notacroissant.com/app" } });
describe("reviewed bilingual campaigns", () => {
  it("requires both languages for everyone and only the selected language for a segment", () => {
    const c = content(); c.en.message = "";
    expect(() => validateCampaignForSend({ name: "Batch", audience: "all", content: c })).toThrow("inglés");
    expect(() => validateCampaignForSend({ name: "Batch", audience: "es", content: c })).not.toThrow();
  });
  it("keeps draft content empty until the owner writes it", () => { expect(emptyCampaignContent().es.message).toBe(""); expect(emptyCampaignContent().en.subject).toBe(""); });
  it.each(["javascript:alert(1)", "https://www.notacroissant.com.evil.test/app", "https://www.notacroissant.com/api/orders", "https://www.notacroissant.com/guest#secret", "https://www.notacroissant.com/app?token=private", "https://user:password@www.notacroissant.com/app", "http://www.notacroissant.com/app"])("rejects unsafe or private CTA %s", url => {
    const c = content(); c.es.ctaUrl = url; expect(() => normalizeCampaignContent(c)).toThrow();
  });
  it("allows the public store and brand's Instagram without interpreting customer markup", () => {
    const c = content(); c.en.ctaUrl = "https://www.instagram.com/notacroissantnyc/"; c.es.message = "<script>not executable</script>";
    expect(normalizeCampaignContent(c).es.message).toBe(c.es.message);
  });
  it("rejects header injection and excessive message size", () => {
    const c = content(); c.es.subject = "Hi\r\nBcc: other@example.test"; expect(() => normalizeCampaignContent(c)).toThrow();
    c.es.subject = "Hi"; c.es.message = "x".repeat(12001); expect(() => normalizeCampaignContent(c)).toThrow();
  });
  it("allows no CTA but never half a button", () => {
    const c = content(); c.es.ctaUrl = "";
    expect(() => validateCampaignForSend({ name: "Batch", audience: "es", content: c })).toThrow();
    c.es.ctaLabel = ""; expect(() => validateCampaignForSend({ name: "Batch", audience: "es", content: c })).not.toThrow();
  });
});
describe("safe email retry boundary", () => {
  it("requires an explicit offset and a real calendar date for scheduling", () => {
    expect(() => campaignScheduledTime("2027-02-30T10:00:00Z")).toThrow("no existe");
    expect(() => campaignScheduledTime("2027-02-28T24:00:00Z")).toThrow("no existe");
    expect(() => campaignScheduledTime("2027-02-28T10:00")).toThrow("zona horaria");
    expect(campaignScheduledTime("2027-02-28T10:00:00-05:00")).toBe(Date.parse("2027-02-28T15:00:00Z"));
  });
  it("never retries a provider-accepted, opted-out or permanently rejected message", () => {
    expect(emailRetryAllowed({ status: "failed", providerId: "provider" })).toBe(false);
    expect(emailRetryAllowed({ status: "suppressed" })).toBe(false);
    expect(emailRetryAllowed({ status: "failed", permanentFailure: true })).toBe(false);
  });
  it("stops uncertain attempts exactly at the safety window while allowing a known rejection", () => {
    const now = 100_000_000, firstAttemptAt = now - EMAIL_RETRY_WINDOW_MS;
    expect(emailRetryAllowed({ status: "unknown", firstAttemptAt }, now)).toBe(false);
    expect(emailRetryAllowed({ status: "unknown", firstAttemptAt: firstAttemptAt + 1 }, now)).toBe(true);
    expect(emailRetryAllowed({ status: "failed", firstAttemptAt }, now)).toBe(true);
  });
});

# GA4 release checklist — draft, disabled by default

Property measurement ID: G-T7WGQJMNQH. This is a public ID, not an API secret.

Do not enable NEXT_PUBLIC_GOOGLE_ANALYTICS_ENABLED until the following are verified:
- GA4 Admin > Data streams > web stream for www.notacroissant.com: correct ID and domain; turn off Enhanced measurement and automatic event detection (in particular history changes, forms, searches, scrolls, outbound links and downloads). Do not link advertising destinations or turn on Google signals, personalized advertising or user-provided data collection. Check data redaction settings.
- Review this implementation, the bilingual privacy disclosure and the consent boundary. Existing first-party grants are not automatically treated as Google consent. New or renewed explicit choices after disclosure enable GA only if the release flag is on.
- CI/typecheck/lint/test/build and privacy regressions must pass. Test with network inspection in a controlled deployment using an isolated test stream or mocked Google requests. Check initial accept, reject, outside dismissal, prior consent, withdrawal, privacy signals, cross-tab changes, staff/login transitions, and rapid SPA transitions from public routes into checkout, account, admin and tokenized order links. Inspect **all** Google requests for sensitive URL parameters, referrers, titles and PII (not merely manual page_view events). If the tag emits on excluded routes or after withdrawal, do not release; use a different architecture.
- Confirm Google Analytics Realtime receives a consented public visit after production activation. No real checkout/payment/customer mutation for this QA. No historic GA backfill. This first phase is public page views; purchase and revenue events are deliberately out of scope, with first-party funnel retained.
- Rollback: disable the flag and redeploy. Never publish a preview or draft to the production domain automatically.

Google docs: https://developers.google.com/tag-platform/security/guides/consent?consentmode=basic ; https://developers.google.com/analytics/devguides/collection/ga4/views ; https://developers.google.com/tag-platform/security/guides/privacy .

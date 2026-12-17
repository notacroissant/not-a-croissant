# Google Analytics 4 on the storefront

The **NotWeb** stream in property **not-acroissant** uses public measurement ID
`G-T7WGQJMNQH`. Its public URL is `https://www.notacroissant.com`. Set
`NEXT_PUBLIC_GOOGLE_ANALYTICS_ENABLED=true` on the production build only.
Unset it and rebuild to turn off the integration. Previews and other hosts
are excluded by a separate origin check.

The banner describes the provider in Spanish and English. Only a new explicit
acceptance with that disclosure permits Google Analytics. Older grants keep
their original scope until the visitor chooses again in Cookie preferences.
Denial, expiry, unavailable storage, Do Not Track, Global Privacy Control and
identified staff all prevent measurement. No credentials or order identifiers
are used. This is independent of the internal visit and purchase report.

The app reuses an empty, same-origin measurement document across eligible
public views. Its referrer policy suppresses the HTTP referrer and its CSP
restricts network destinations. The app supplies only a fixed public page
address, title and referring origin to the tag. The document is removed when
permission ends, staff sign in or the visitor leaves public pages. No Google
Analytics script runs in the parent page, checkout,
customer account, order links or admin routes. Automatic page views are
disabled. Leave enhanced measurement, Google signals, advertising and
user-provided data collection off. No ecommerce events or historical import.

## Verify releases

- Run `npx vitest run googleAnalytics cookieConsent funnelClient funnelReport`
  plus the standard CI and release checks in [development](development.md).
- With synthetic data, intercept Google collection requests and inspect each
  request. Test rejection, acceptance, private navigation, rapid transitions,
  withdrawal across tabs, privacy signals and staff. Check for duplicate views,
  unfiltered query strings, fragments, referring paths or customer details.
- Verify the production domain and ID in the GA4 stream settings. After promotion
  use a signed-out browser to accept optional analytics on a public page.
  Check Realtime for a page view. Do not place an order or start a payment.

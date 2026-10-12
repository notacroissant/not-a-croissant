# Public SEO

Public paths: `/`, `/app`, `/medialunas`, `/catering`, `/products/<stable-product-id>`. Both canonical language versions explicitly include `?lang=en` or `?lang=es`, so cookies and account preferences cannot change the content of an indexed language URL. Existing bare links continue to work and canonicalize to the selected language. Checkout, referral and private order paths are not moved.

`src/proxy.ts` strips spoofed locale/path headers and sets request-local language metadata. It does not authenticate requests or replace existing authorization. Nonmarketing pages and nonpublic hosts receive X-Robots-Tag noindex. robots.txt permits crawlers to read these responses rather than hiding the noindex behind Disallow. API/auth helper routes remain disallowed.

The shop receives a server-rendered retail catalog seed. Live Firestore and /api/catalog updates remain in place. Only the catalog bypasses the session spinner; checkout and protected pages retain their existing guards. No order, payment, promotion or stock-write APIs changed.

Product detail pages, offers and sitemap use the same request-level public projection. Wholesale prices and kitchen configuration are not serialized. A failed catalog read does not publish fabricated fallback prices or permanently cache an empty sitemap. Offers identify the purchased pack quantity, not a misleading single-unit fraction. No ratings, reviews, physical address, delivery promise or shipping cost is invented.

Search Console remains a separate account task: verify the domain property, submit https://www.notacroissant.com/sitemap.xml, inspect representative English/Spanish/store/product URLs, and request indexing. No verification token has been invented. Google controls crawling, indexing and search appearance.

Core Web Vitals require field data or a documented Lighthouse/PageSpeed run. Removing the catalog auth wait and reusing optimized images are implementation changes, not a claimed score. Do not report a numerical performance improvement without measurement.

Tests: src/lib/__tests__/seo.test.ts and i18nPreference.test.tsx, including reactive query navigation and preserved cart storage. Also run the existing typecheck, full test suite and production build before release. Smoke-test canonical/hreflang/lang, sitemap and robots, missing/inactive products, price/schema consistency, store HTML without JavaScript, language toggles, existing cart persistence and private-route noindex after deployment.

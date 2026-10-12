# Shareable promotion links

The promotion panel offers Copy code and Copy link. Each existing or new code has `https://www.notacroissant.com/promo/CODE`; copying never activates a paused offer. Shared text includes this link.

The GET route only redirects to `/app?promo=CODE`, retaining allowed language/UTM parameters. It does not read or write coupon usage, membership, orders or stock. Invalid path codes are rejected without truncation. Arbitrary redirect, identity and private-order parameters are never forwarded. Responses are no-store and noindex.

The store captures the explicitly selected code in functional session storage (first-party cookie fallback, at most 24 hours), then removes only the consumed promotion URL parameters. Ordinary navigation, language changes and sign-in do not discard it. A new explicit link replaces the previous code; codes never stack. Removing a promotion clears the selection. Only the code and expiry are persisted, never eligibility, discount amounts or account data.

Checkout pre-fills and automatically calls the existing validator when the cart and authentication are ready. Cart/account changes invalidate the preview and trigger revalidation. Failed requests do not loop. An unvalidated linked promotion blocks order submission until validated or explicitly removed, preventing silent full-price orders. The existing server still checks eligibility, dates, minima, account restrictions, gift rules and quota on order creation/payment. An accepted order clears the local link selection without consuming extra uses. Previous/pending orders keep their existing recovery flow.

Test link syntax/redirects, persistence/removal, cart revalidation, sign-in, stale responses and no order submission during pending validation. Run existing coupon, guest-checkout, order-reservation and first-payment suites before release.

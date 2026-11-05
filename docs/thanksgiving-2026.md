# Thanksgiving 2026: temporary layer, same storefront

Scope: a slim top strip on `/` and `/app`, a user-opened accessible native dialog, subtle warm accents, real existing product photography, and the existing cart/checkout. No new marketing page, automatic popup, checkout advertisement, new catalog SKU, changed normal prices, or changed payment flow.

Offer approved November 5, 2026: six classic fresh medialunas plus six dulce de leche medialunas for $35, delivery extra, for November 26 delivery in Manhattan/Brooklyn subject to confirmation. The existing delivery-before-payment confirmation still applies. A complete bundle can repeat; other quantities remain at their ordinary prices. Offers do not stack. The two underlying product lines remain visible to the kitchen.

## Dates and availability

Sale window: November 5 at 00:00 through November 24 at 23:59:59, America/New_York. The November 25 midnight cutoff follows the existing requirement of 24 hours before the start of the delivery day. The banner/modal disappear automatically at the cutoff. No cron or background task is needed. This does not prevent payment or replay of an existing accepted order.

The public status endpoint is read-only and fails closed. It checks the active coupon, its contract and quota, the live catalog prices/availability, store closure, blocked dates, the delivery calendar, and configured daily production capacity. It does not reveal customer/order records. The order handler remains authoritative for actual stock, capacity, coupon reservation, and payment.

## Controlled activation

Production must have `THANKSGIVING_2026_ENABLED=true` and a random server-only `THANKSGIVING_2026_ACTIVATION_TOKEN` of at least 32 bytes. Never prefix that token with `NEXT_PUBLIC_`, commit it, or return it to the client.

An authorized release operator sends a single POST to `/api/campaigns/thanksgiving` with that activation token as a Bearer token. The endpoint accepts no configurable request body and cannot change an arbitrary promotion. Preview environments are forbidden from activation.

The Firestore transaction creates only `coupons/NOTTHANKSGIVING2026`, the one-time marker `campaigns/thanksgiving-2026`, and a delivery exception for November 26. It preserves the ordinary weekly schedule and every other configuration field. It refuses to override an explicitly closed store/day or an existing colliding coupon. Repeat activation never resets usage, unpauses, or recreates a deleted promotion.

After activation, GET `/api/campaigns/thanksgiving` should return `active:true`. Visitors never call the activation endpoint; the reservation button only reads availability and modifies their local cart. Activation can be safely retried to learn whether the marker already exists.

## Pause / stop

Pause `NOTTHANKSGIVING2026` in the existing Promotions panel. That stops new redemptions immediately and removes marketing on the next status refresh (at most a minute in an open visible tab; the action always rechecks). Deleting the promotion also stops it without automatic recreation. Closing the delivery date or the store also removes the offer. No permanent redesign needs reversing.

The fixed bundle contract is intentionally guarded: editing the coupon's monetary formula, gifts/account restrictions, or the source product prices hides the offer rather than continuing to advertise a false $35 total. Pause/quotas/dates can still restrict availability. Changing the bundle recipe/price requires updating its explicit pricing rule and tests.

## Validation

`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

New tests cover one/multiple bundles, dozen-price breaks, leftovers, unrelated items/shipping, gifts, altered totals, expiration, pause/quota, unchanged ordinary coupons, exact delivery date, request-body preservation, and bounded parsing. No test should place a real order, send a customer message, or charge a card.

Browser checks: English/Spanish; 390px and desktop; no automatic opening; visible close button, Escape, focus return, scroll containment; existing cart and promotion replacement disclosure; no repeat additions on refresh; no strip/dialog on checkout; no horizontal overflow. Existing prices in the shop remain pre-discount, with an explicit banner note that the promotion is applied at checkout.

`couponBase.ts` preserves the original promotion engine byte-for-byte. `api/orders/createOrder.ts` preserves the original authenticated order/payment handler byte-for-byte. The small wrappers isolate this campaign and retain the original idempotency and reservation logic.

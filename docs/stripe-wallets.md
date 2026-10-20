# Apple Pay and Google Pay

The shared StripePayment component uses Stripe Express Checkout above the card
form. Wallets confirm the same server-created PaymentIntent; no client-created
amounts, new checkout route, or second payment is introduced. Delivery approval,
Zelle-only orders, fees and webhook reconciliation remain unchanged.

## Activation checklist

- In Stripe's Payment methods settings, verify Apple Pay is enabled.
- Register the actual checkout host (www.notacroissant.com, and the root domain
  if checkout is served there) under Payment method domains, in live and test
  environments. Verify its Apple Pay status is active and HTTPS is valid.
- Use an eligible device/browser with a configured wallet. An unavailable wallet
  must not leave an empty button; the card form remains usable.
- Test in Stripe test mode on an authorized test deployment: successful wallet
  payment, cancellation, decline, network error/retry, and card fallback. Confirm
  the webhook marks exactly one order paid for the correct amount.
- Verify mobile layout and language switching; do not place real customer orders
  or charge live cards to run automated tests.

Unit tests mock the Stripe SDK boundary, not Apple Pay itself. Passing them does
not establish that the Stripe account/domain is activated or that a real wallet
payment has been verified. No live account settings were changed by this patch.
